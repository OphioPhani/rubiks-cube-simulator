import {
  DEFAULT_INNER_BODY_COLOR,
  getInnerBodyColor,
  getInnerBodyPalette,
  setInnerBodyColor,
  subscribeInnerBodyColor,
  type InnerBodyColor,
  type InnerBodyPalette,
} from './src/lib/innerBodyTheme';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL: ${name}`);
    console.error('   ', err instanceof Error ? err.message : err);
    failed++;
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function runTests(): void {
  console.log('\n=== Running Inner Body Theme Tests ===\n');

  test('1. Default inner body color is black and matches DEFAULT_INNER_BODY_COLOR', () => {
    assert(DEFAULT_INNER_BODY_COLOR === 'black', 'Default constant must be black');
    assert(getInnerBodyColor() === 'black', 'Initial getInnerBodyColor() must be black');
  });

  test('2. Black vs White palettes provide distinct dark and bright hexes across all 4 cube modes', () => {
    const black = getInnerBodyPalette('black');
    const white = getInnerBodyPalette('white');

    const keys: Array<keyof InnerBodyPalette> = [
      'rubikPlastic',
      'mirrorBody',
      'pyraminxBody',
      'gearHousing',
      'gearCoreSphere',
      'gearCharcoal',
      'gearGunmetal',
    ];

    for (const key of keys) {
      const bLum = hexLuminance(black[key]);
      const wLum = hexLuminance(white[key]);
      assert(
        black[key] !== white[key],
        `Palette key ${key} must differ between black and white`
      );
      assert(bLum < 0.25, `Black ${key} (${black[key]}) luminance ${bLum.toFixed(3)} must be < 0.25`);
      assert(wLum > 0.65, `White ${key} (${white[key]}) luminance ${wLum.toFixed(3)} must be > 0.65`);
    }
  });

  test('3. subscribeInnerBodyColor fires immediately, updates on toggle, and stops after unsubscribe', () => {
    const events: Array<{ color: InnerBodyColor; rubik: string; gear: string }> = [];
    const unsubscribe = subscribeInnerBodyColor((color, palette) => {
      events.push({ color, rubik: palette.rubikPlastic, gear: palette.gearHousing });
    });

    assert(events.length === 1 && events[0].color === 'black', 'Must fire immediately with black');

    setInnerBodyColor('black');
    assert(events.length === 1, 'Setting same color must be a no-op');

    setInnerBodyColor('white');
    assert(events.length === 2 && events[1].color === 'white', 'Must notify on white switch');
    assert(
      events[1].rubik === getInnerBodyPalette('white').rubikPlastic &&
        events[1].gear === getInnerBodyPalette('white').gearHousing,
      'White palette values must match'
    );

    unsubscribe();
    setInnerBodyColor('black');
    assert(events.length === 2, 'Unsubscribed listener must not receive further updates');
    assert(getInnerBodyColor() === 'black', 'State must return cleanly to black');
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Inner Body Theme Results: ${passed} passed, ${failed} failed`);
  console.log(`${'='.repeat(50)}`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
