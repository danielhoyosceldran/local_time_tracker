import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TimeFieldComponent } from '../../../shared/datetime/ui/time-field';
import { SettingsDraftService } from '../../../services/settings-draft.service';
import { SettingsSectionComponent } from '../shared/section';
import { SettingRowComponent } from '../shared/setting-row';
import { ToggleComponent } from '../shared/toggle';
import { NumberInputComponent } from '../shared/number-input';
import { TranslatePipe } from '../../../i18n/translate.pipe';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-lunch-section',
  standalone: true,
  imports: [
    TimeFieldComponent,
    SettingsSectionComponent,
    SettingRowComponent,
    ToggleComponent,
    NumberInputComponent,
    TranslatePipe,
  ],
  template: `
    <app-settings-section [title]="'lunch.sectionTitle' | t" iconBg="bg-orange-100 text-orange-700">
      <svg aria-hidden="true" icon class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
      </svg>
      <div header-extra>
        <app-toggle
          [label]="'lunch.sectionTitle' | t"
          [checked]="draft.lunchEnabled()"
          tone="orange"
          (changed)="draft.lunchEnabled.set($event)"
        />
      </div>

      <app-setting-row [label]="'lunch.hourLabel' | t" [hint]="'lunch.hourHint' | t">
        <app-time-field
          [value]="draft.lunchHour()"
          (valueChange)="draft.lunchHour.set($event)"
          [format]="draft.timeFormat()"
          [step]="15"
        />
      </app-setting-row>

      <app-setting-row [label]="'lunch.durationLabel' | t">
        <app-number-input
          [value]="draft.lunchDurationMin()"
          [min]="0" [max]="180"
          (changed)="draft.lunchDurationMin.set($event)"
        />
      </app-setting-row>

      <app-setting-row [label]="'lunch.enableButtonLabel' | t" [hint]="'lunch.enableButtonHint' | t">
        <app-toggle
          [checked]="draft.lunchBreakButtonEnabled()"
          tone="orange"
          (changed)="draft.lunchBreakButtonEnabled.set($event)"
        />
      </app-setting-row>
    </app-settings-section>
  `,
})
export class LunchSectionComponent {
  draft = inject(SettingsDraftService);
}
