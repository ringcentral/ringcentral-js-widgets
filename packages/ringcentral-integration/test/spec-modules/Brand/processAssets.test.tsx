import {
  autorun,
  examples,
  Given,
  Scenario,
  Step,
  Then,
  title,
  ut,
  When,
} from '@ringcentral-integration/test-utils';

import { processAssets, type BrandConfig } from '../../../modules/Brand';

interface ExampleItem {
  desc: string;
  origin: string;
  assets: BrandConfig['assets'];
  expectedAssets: BrandConfig['assets'];
  assertSameReference?: boolean;
}

const assets: BrandConfig['assets'] = {
  logo: '/assets/logo.svg',
  icon: '/assets/icon.png',
};

const alreadyProcessedAssets: BrandConfig['assets'] = {
  $$processed$$: '1',
  logo: '/assets/logo.svg',
  icon: '/assets/icon.png',
};

const testExamples: ExampleItem[] = [
  {
    desc: 'returns original assets when origin is null',
    origin: null as any,
    assets,
    expectedAssets: {
      logo: '/assets/logo.svg',
      icon: '/assets/icon.png',
    },
    assertSameReference: true,
  },
  {
    desc: 'returns original assets when origin is undefined',
    origin: undefined as any,
    assets,
    expectedAssets: {
      logo: '/assets/logo.svg',
      icon: '/assets/icon.png',
    },
    assertSameReference: true,
  },
  {
    desc: 'returns original assets when origin is empty string',
    origin: '',
    assets,
    expectedAssets: {
      logo: '/assets/logo.svg',
      icon: '/assets/icon.png',
    },
    assertSameReference: true,
  },
  {
    desc: 'returns original assets directly when assets is already processed ($$processed$$ is true)',
    origin: 'https://fake.com',
    assets: alreadyProcessedAssets,
    expectedAssets: alreadyProcessedAssets,
    assertSameReference: true,
  },
  {
    desc: 'prefixes assets relative path when origin is "."',
    origin: '.',
    assets,
    expectedAssets: {
      $$processed$$: '1',
      logo: './assets/logo.svg',
      icon: './assets/icon.png',
    },
  },
  {
    desc: 'prefixes assets relative path when origin is "./"',
    origin: './',
    assets,
    expectedAssets: {
      $$processed$$: '1',
      logo: './assets/logo.svg',
      icon: './assets/icon.png',
    },
  },
  {
    desc: 'combines origin and asset path when origin is "https://fake.com"',
    origin: 'https://fake.com',
    assets,
    expectedAssets: {
      $$processed$$: '1',
      logo: 'https://fake.com/assets/logo.svg',
      icon: 'https://fake.com/assets/icon.png',
    },
  },
  {
    desc: 'removes trailing slashes from origin and combines with asset path',
    origin: 'https://fake.com//',
    assets,
    expectedAssets: {
      $$processed$$: '1',
      logo: 'https://fake.com/assets/logo.svg',
      icon: 'https://fake.com/assets/icon.png',
    },
  },
  {
    desc: 'resolves relative URL using new URL when asset starts with ".." and origin is valid URL',
    origin: 'https://fake.com/sub/dir',
    assets: {
      logo: '../assets/logo.svg',
      icon: '/assets/icon.png',
    },
    expectedAssets: {
      $$processed$$: '1',
      logo: 'https://fake.com/sub/assets/logo.svg',
      icon: 'https://fake.com/sub/dir/assets/icon.png',
    },
  },
  {
    desc: 'falls back to origin/url in catch block when asset starts with ".." and origin is relative/invalid URL base',
    origin: '.',
    assets: {
      logo: '../assets/logo.svg',
      icon: '/assets/icon.png',
    },
    expectedAssets: {
      $$processed$$: '1',
      logo: './../assets/logo.svg',
      icon: './assets/icon.png',
    },
  },
  {
    desc: 'skips asset when asset url is empty string or falsy',
    origin: 'https://fake.com',
    assets: {
      logo: '/assets/logo.svg',
      emptyIcon: '',
      nullIcon: null as any,
      undefinedIcon: undefined as any,
    },
    expectedAssets: {
      $$processed$$: '1',
      logo: 'https://fake.com/assets/logo.svg',
    },
  },
  {
    desc: 'processes array of asset urls with valid absolute origin',
    origin: 'https://fake.com',
    assets: {
      icons: ['/assets/icon1.png', '../assets/icon2.png'],
      logo: '/assets/logo.svg',
    },
    expectedAssets: {
      $$processed$$: '1',
      icons: [
        'https://fake.com/assets/icon1.png',
        'https://fake.com/assets/icon2.png',
      ],
      logo: 'https://fake.com/assets/logo.svg',
    },
  },
  {
    desc: 'processes array of asset urls with relative origin and ".." path',
    origin: './app',
    assets: {
      icons: ['/assets/icon1.png', '../assets/icon2.png'],
    },
    expectedAssets: {
      $$processed$$: '1',
      icons: ['./app/assets/icon1.png', './app/../assets/icon2.png'],
    },
  },
];

@autorun(test)
@ut
@title('Unit Test for processAssets: ${desc}')
class TestProcessAssets extends Step {
  @examples(testExamples)
  run() {
    let result: BrandConfig['assets'];
    return (
      <Scenario desc="Unit Test processAssets">
        <Given
          desc="Function is provided"
          action={() => {
            expect(processAssets).toEqual(expect.any(Function));
          }}
        />
        <When
          desc="Function is called with parameters provided"
          action={(example: ExampleItem) => {
            result = processAssets(example.assets, example.origin);
          }}
        />
        <Then
          desc="Return value should be as expected"
          action={(example: ExampleItem) => {
            expect(result).toEqual(example.expectedAssets);
            if (example.assertSameReference) {
              expect(result).toBe(example.assets);
            }
          }}
        />
      </Scenario>
    );
  }
}
