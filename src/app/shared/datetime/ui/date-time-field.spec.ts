import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DateTimeFieldComponent } from './date-time-field';

@Component({
  standalone: true,
  imports: [ReactiveFormsModule, DateTimeFieldComponent],
  template: `
    <app-date-time-field id="form" [formControl]="control" />
    <app-date-time-field id="bound" [value]="bound()" (valueChange)="bound.set($event)" />
  `,
})
class HostComponent {
  readonly control = new FormControl<Date | null>(new Date(2026, 11, 16, 9, 30));
  readonly bound = signal<Date | null>(new Date(2026, 0, 2, 17, 5));
}

describe('DateTimeFieldComponent', () => {
  async function render() {
    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [provideZonelessChangeDetection()],
    }).compileComponents();
    const fixture = TestBed.createComponent(HostComponent);
    await fixture.whenStable();
    const boxes = (id: string) =>
      Array.from(fixture.nativeElement.querySelectorAll(`#${id} input`) as NodeListOf<HTMLInputElement>).map(i => i.value);
    return { fixture, boxes };
  }

  it('shows the form value (the unbound [value] input must not clear it)', async () => {
    const { boxes } = await render();
    expect(boxes('form')).toEqual(['16/12/2026', '09:30']);
  });

  it('shows a [value] binding', async () => {
    const { boxes } = await render();
    expect(boxes('bound')).toEqual(['02/01/2026', '17:05']);
  });

  it('writes typed changes back to the form as a Date', async () => {
    const { fixture } = await render();
    const time = fixture.nativeElement.querySelectorAll('#form input')[1] as HTMLInputElement;
    time.value = '1745';
    time.dispatchEvent(new Event('input'));
    time.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    const value = fixture.componentInstance.control.value!;
    expect([value.getDate(), value.getHours(), value.getMinutes()]).toEqual([16, 17, 45]);
  });
});
