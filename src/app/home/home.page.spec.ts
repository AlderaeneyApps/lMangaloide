import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { HomePage } from './home.page';

describe('HomePage', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HomePage,
        TranslocoTestingModule.forRoot({
          langs: { en: { home: { title: 'Home' } } },
          translocoConfig: { availableLangs: ['en'], defaultLang: 'en' },
        }),
      ],
    }).compileComponents();
  });

  it('shows its title', () => {
    const fixture = TestBed.createComponent(HomePage);
    fixture.detectChanges();
    const title: HTMLElement = fixture.nativeElement.querySelector('ion-title');
    expect(title.textContent?.trim()).toBe('Home');
  });
});
