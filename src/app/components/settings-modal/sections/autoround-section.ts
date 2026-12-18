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
  selector: 'app-autoround-section',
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
    <app-settings-section [title]="'autoround.title' | t" iconBg="bg-amber-100 text-amber-700">
      <svg aria-hidden="true" icon class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h5M20 20v-5h-5M5 19a9 9 0 0014-7M19 5a9 9 0 00-14 7"/>
      </svg>
      <div header-extra>
        <app-toggle
          [label]="'autoround.title' | t"
          [checked]="draft.marginEnabled()"
          tone="amber"
          (changed)="draft.marginEnabled.set($event)"
        />
      </div>

      <app-setting-row
        [label]="'autoround.margin' | t"
        [hint]="'autoround.marginHintLong' | t"
      >
        <app-number-input
          [value]="draft.marginMinutes()"
          [min]="1" [max]="60"
          (changed)="draft.marginMinutes.set($event)"
        />
      </app-setting-row>

      <app-setting-row
        [label]="'autoround.window' | t"
        [hint]="'autoround.windowHint' | t"
      >
        <app-toggle
          [checked]="draft.marginWindowEnabled()"
          tone="amber"
          (changed)="draft.marginWindowEnabled.set($event)"
        />
      </app-setting-row>

      @if (draft.marginWindowEnabled()) {
        <app-setting-row [label]="'autoround.windowStart' | t">
          <app-time-field
            [value]="draft.marginWindowStart()"
            (valueChange)="draft.marginWindowStart.set($event)"
            [format]="draft.timeFormat()"
            [step]="15"
          />
        </app-setting-row>

        <app-setting-row [label]="'autoround.windowEnd' | t">
          <app-time-field
            [value]="draft.marginWindowEnd()"
            (valueChange)="draft.marginWindowEnd.set($event)"
            [format]="draft.timeFormat()"
            [step]="15"
          />
        </app-setting-row>
      }
    </app-settings-section>
  `,
})
export class AutoroundSectionComponent {
  draft = inject(SettingsDraftService);
}
