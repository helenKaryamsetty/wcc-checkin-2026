import { TestBed } from '@angular/core/testing';
import { ElementRef } from '@angular/core';
import { BrowserQRCodeReader, IScannerControls } from '@zxing/browser';
import { IllegalArgumentException, NotFoundException } from '@zxing/library';
import { AppComponent } from './app.component';

describe('Check-in desk', () => {
  let app: AppComponent;
  let rpc: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [AppComponent] });
    app = TestBed.createComponent(AppComponent).componentInstance;
    rpc = jasmine.createSpy('rpc');
    Object.defineProperty(app, 'client', { value: { rpc } });
  });

  it('shows the scanner immediately without a sign-in', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('Open camera');
    expect(page.textContent).toContain('Search for a guest instead');
    expect(page.textContent).not.toContain('Sign in');
    fixture.destroy();
  });

  it('rejects invalid QR payloads without contacting the database', async () => {
    await app.checkIn('https://example.com/not-a-ticket');
    expect(rpc).not.toHaveBeenCalled();
    expect(app.error).toContain('not a valid');
  });

  it('allows only one request while a scan is in flight', async () => {
    let resolve!: (value: object) => void;
    rpc.and.returnValue(new Promise(res => { resolve = res; }));
    const first = app.checkIn('wcc-abc123');
    await app.checkIn('WCC-ABC123');
    expect(rpc).toHaveBeenCalledOnceWith('check_in_attendee', { p_code: 'WCC-ABC123' });
    resolve({ data: [{ outcome: 'checked_in', registration_code: 'WCC-ABC123' }], error: null });
    await first;
    expect(app.result?.outcome).toBe('checked_in');
  });

  it('reports an already-used ticket with its original timestamp', async () => {
    rpc.and.resolveTo({ data: [{
      outcome: 'already_checked_in', registration_code: 'WCC-ABC123',
      full_name: 'Guest', phone: '1234567890', checked_in: true,
      checked_in_at: '2026-12-12T08:30:00Z'
    }], error: null });
    await app.checkIn('WCC-ABC123');
    expect(app.result?.outcome).toBe('already_checked_in');
    expect(app.result?.checked_in_at).toBe('2026-12-12T08:30:00Z');
  });

  it('checks in the selected code rather than a shared name or phone', async () => {
    rpc.and.resolveTo({ data: [], error: null });
    await app.checkIn('WCC-ABC124');
    expect(rpc).toHaveBeenCalledOnceWith('check_in_attendee', { p_code: 'WCC-ABC124' });
    expect(app.error).toContain('not found');
  });

  it('does not claim success when the database request fails', async () => {
    rpc.and.resolveTo({ data: null, error: { message: 'connection failed' } });
    await app.checkIn('WCC-ABC123');
    expect(app.result).toBeNull();
    expect(app.error).toContain('could not be confirmed');
  });

  it('keeps scanning when no QR is found but reports an unexpected decoder failure', async () => {
    let callback!: Parameters<BrowserQRCodeReader['decodeFromConstraints']>[2];
    const controls: IScannerControls = { stop: jasmine.createSpy('stop') };
    spyOn(BrowserQRCodeReader.prototype, 'decodeFromConstraints').and.callFake(async (_constraints, _preview, onScan) => {
      callback = onScan;
      return controls;
    });
    app.video = new ElementRef(document.createElement('video'));
    await app.startCamera();
    callback(undefined, new NotFoundException(), controls);
    expect(app.scanning).toBeTrue();
    expect(app.error).toBe('');
    callback(undefined, new IllegalArgumentException(), controls);
    expect(app.scanning).toBeFalse();
    expect(app.error).toContain('scanner stopped');
    expect(controls.stop).toHaveBeenCalledTimes(1);
  });

  it('keeps scanning when a minified build renames the expected no-QR exception', async () => {
    let callback!: Parameters<BrowserQRCodeReader['decodeFromConstraints']>[2];
    const controls: IScannerControls = { stop: jasmine.createSpy('stop') };
    spyOn(BrowserQRCodeReader.prototype, 'decodeFromConstraints').and.callFake(async (_constraints, _preview, onScan) => {
      callback = onScan;
      return controls;
    });
    app.video = new ElementRef(document.createElement('video'));
    await app.startCamera();
    const minified = new NotFoundException();
    Object.defineProperty(minified, 'name', { value: 't' });
    callback(undefined, minified, controls);
    expect(app.scanning).toBeTrue();
    expect(controls.stop).not.toHaveBeenCalled();
  });

  it('handles a decoder failure before camera startup finishes', async () => {
    const controls: IScannerControls = { stop: jasmine.createSpy('stop') };
    spyOn(BrowserQRCodeReader.prototype, 'decodeFromConstraints').and.callFake(async (_constraints, _preview, callback) => {
      callback(undefined, new IllegalArgumentException(), controls);
      return controls;
    });
    app.video = new ElementRef(document.createElement('video'));
    await app.startCamera();
    expect(app.scanning).toBeFalse();
    expect(app.error).toContain('scanner stopped');
    expect(controls.stop).toHaveBeenCalledTimes(1);
  });
});
