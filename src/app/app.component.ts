import { DatePipe, isPlatformBrowser } from '@angular/common';
import { Component, ElementRef, inject, OnDestroy, OnInit, PLATFORM_ID, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { IScannerControls } from '@zxing/browser';
import { environment } from '../environments/environment';
import { CarnivalHeaderComponent } from './carnival-header/carnival-header.component';

interface Attendee {
  registration_code: string;
  full_name: string;
  phone: string;
  checked_in: boolean;
  checked_in_at: string | null;
}

interface CheckinResult extends Attendee {
  outcome: 'checked_in' | 'already_checked_in';
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [FormsModule, DatePipe, CarnivalHeaderComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit, OnDestroy {
  @ViewChild('video') video?: ElementRef<HTMLVideoElement>;
  private readonly platformId = inject(PLATFORM_ID);
  private client?: SupabaseClient;
  private controls?: IScannerControls;
  private cameraGeneration = 0;
  private searchGeneration = 0;
  private destroyed = false;

  ready = false;
  busy = false;
  cameraStarting = false;
  scanning = false;
  searchMode = false;
  query = '';
  searching = false;
  searched = false;
  attendees: Attendee[] = [];
  result: CheckinResult | null = null;
  error = '';

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) return;
    this.client = createClient(environment.supabaseUrl, environment.supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    this.ready = true;
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopCamera();
  }

  async startCamera(): Promise<void> {
    if (!this.video || this.scanning || this.cameraStarting || this.busy) return;
    this.result = null;
    this.error = '';
    this.searchMode = false;
    this.cameraStarting = true;
    const generation = ++this.cameraGeneration;
    let scannerStopped = false;
    try {
      const [{ BrowserQRCodeReader }, { ChecksumException, FormatException, NotFoundException }] = await Promise.all([
        import('@zxing/browser'),
        import('@zxing/library')
      ]);
      if (generation !== this.cameraGeneration || this.destroyed || !this.video) return;
      const reader = new BrowserQRCodeReader();
      const controls = await reader.decodeFromConstraints(
        { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        this.video.nativeElement,
        (scan, scanError, scanner) => {
          if (generation !== this.cameraGeneration || this.busy) return;
          if (scan) {
            scanner.stop();
            scannerStopped = true;
            this.controls = undefined;
            this.stopCamera();
            void this.checkIn(scan.getText());
          } else if (scanError && !(scanError instanceof NotFoundException || scanError instanceof ChecksumException || scanError instanceof FormatException)) {
            scanner.stop();
            scannerStopped = true;
            this.controls = undefined;
            this.stopCamera();
            this.error = 'The scanner stopped unexpectedly. Open the camera again or search for the guest.';
          }
        }
      );
      if (generation !== this.cameraGeneration || this.destroyed) {
        if (!scannerStopped) controls.stop();
        return;
      }
      this.controls = controls;
      this.scanning = true;
    } catch {
      if (generation === this.cameraGeneration) {
        this.error = 'Camera unavailable. Allow camera access and use HTTPS, or search for the attendee instead.';
      }
    } finally {
      if (generation === this.cameraGeneration) this.cameraStarting = false;
    }
  }

  stopCamera(): void {
    this.cameraGeneration++;
    this.controls?.stop();
    this.controls = undefined;
    this.scanning = false;
    this.cameraStarting = false;
  }

  showSearch(): void {
    this.stopCamera();
    this.result = null;
    this.error = '';
    this.searchMode = true;
  }

  showScanner(): void {
    this.searchGeneration++;
    this.searching = false;
    this.searchMode = false;
    this.result = null;
    this.error = '';
    this.attendees = [];
    this.searched = false;
  }

  scanNext(): void {
    this.showScanner();
    setTimeout(() => {
      if (!this.destroyed && !this.searchMode && !this.result) {
        void this.startCamera();
      }
    });
  }

  async search(): Promise<void> {
    if (!this.client || this.searching || this.busy) return;
    const query = this.query.trim();
    if (query.length < 3) {
      this.error = 'Enter at least 3 characters to search.';
      return;
    }
    const generation = ++this.searchGeneration;
    this.searching = true;
    this.error = '';
    this.attendees = [];
    this.searched = false;
    try {
      const { data, error } = await this.client.rpc('search_checkin_attendees', { p_query: query });
      if (generation !== this.searchGeneration) return;
      if (error) throw error;
      this.attendees = data as Attendee[];
      this.searched = true;
    } catch {
      if (generation === this.searchGeneration) this.error = 'Search failed. Check your connection and try again.';
    } finally {
      if (generation === this.searchGeneration) this.searching = false;
    }
  }

  async checkIn(rawCode: string): Promise<void> {
    if (!this.client || this.busy) return;
    const code = rawCode.trim().toUpperCase();
    this.result = null;
    this.error = '';
    if (!/^WCC-[0-9A-F]{6}$/.test(code)) {
      this.error = 'This is not a valid carnival ticket QR code.';
      return;
    }
    this.busy = true;
    try {
      const { data, error } = await this.client.rpc('check_in_attendee', { p_code: code });
      if (error) throw error;
      if (!data || data.length === 0) {
        this.error = 'Ticket not found. Check the QR code or search for the attendee.';
        return;
      }
      this.result = data[0] as CheckinResult;
      this.searchMode = false;
      this.searchGeneration++;
      this.searching = false;
    } catch {
      this.error = 'Check-in could not be confirmed. Check your connection and scan again; a retry will show if it was already saved.';
    } finally {
      this.busy = false;
    }
  }
}
