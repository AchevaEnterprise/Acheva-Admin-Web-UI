import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { IDeviceCodeRequired } from '../../../core/security/device-sign-in';

/** What the person typed, and whether to remember this browser. */
export interface IDeviceCodeEntry {
  readonly code: string;
  readonly remember: boolean;
}

/**
 * The second step of signing in on a browser the account has not
 * remembered (2026-12-20): the 6-digit code from the email, "Remember this
 * device" (ticked by default), and a new code once a minute. The page owns
 * the calls; this only collects the code and counts down to a resend.
 * A copy of the staff and student portals' step, in this app's `adm-` classes.
 */
@Component({
  selector: 'app-device-code-step',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  templateUrl: './device-code-step.html',
  styleUrl: './device-code-step.scss',
})
export class DeviceCodeStep {
  readonly held = input.required<IDeviceCodeRequired>();
  readonly busy = input(false);
  /** The last refusal, shown under the box. */
  readonly error = input('');

  readonly submitCode = output<IDeviceCodeEntry>();
  readonly resend = output<void>();
  readonly back = output<void>();

  readonly code = signal('');
  readonly remember = signal(true);
  readonly waitSeconds = signal(0);
  readonly ready = computed(() => /^\d{6}$/.test(this.code()));

  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // A new held answer (a resend, or "too soon") restarts the countdown.
    effect(() => {
      const seconds = this.held().resendInSeconds;
      untracked(() => this.countDown(seconds));
    });
    // A refused code: select it, so the next try replaces it.
    effect(() => {
      if (this.error()) untracked(() => this.codeInput()?.nativeElement.select());
    });
    afterNextRender(() => this.codeInput()?.nativeElement.focus());
    inject(DestroyRef).onDestroy(() => this.stopTimer());
  }

  /** Digits only, six at most — a pasted "123 456" becomes "123456". */
  onCodeInput(event: Event): void {
    const box = event.target as HTMLInputElement;
    const digits = box.value.replace(/\D/g, '').slice(0, 6);
    if (box.value !== digits) box.value = digits;
    this.code.set(digits);
  }

  onRememberChange(event: Event): void {
    this.remember.set((event.target as HTMLInputElement).checked);
  }

  submit(): void {
    if (!this.ready() || this.busy()) return;
    this.submitCode.emit({ code: this.code(), remember: this.remember() });
  }

  private countDown(seconds: number): void {
    this.stopTimer();
    this.waitSeconds.set(Math.max(0, Math.ceil(seconds)));
    if (this.waitSeconds() === 0) return;
    this.timer = setInterval(() => {
      this.waitSeconds.update((left) => Math.max(0, left - 1));
      if (this.waitSeconds() === 0) this.stopTimer();
    }, 1000);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
