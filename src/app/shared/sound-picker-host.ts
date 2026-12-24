import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { SoundPickerModalComponent } from './sound-picker-modal';
import { SoundPickerService } from './sound-picker.service';
import { SoundId } from './sounds';
import { modalEnter, modalLeave } from './modal-motion';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-sound-picker-host',
  standalone: true,
  imports: [SoundPickerModalComponent],
  template: `
    @if (svc.request(); as r) {
      <app-sound-picker-modal
        (animate.enter)="modalEnter($event)"
        (animate.leave)="modalLeave($event)"
        [title]="r.title"
        [current]="r.current()"
        (soundSelected)="onSelect(r.onSelect, $event)"
        (closed)="svc.close()"
      />
    }
  `,
})
export class SoundPickerHostComponent {
  protected readonly modalEnter = modalEnter;
  protected readonly modalLeave = modalLeave;
  svc = inject(SoundPickerService);

  onSelect(cb: (id: SoundId) => void, id: SoundId): void {
    cb(id);
    this.svc.close();
  }
}
