import { AppFeatures } from './AppFeatures';

const createAppFeatures = ({
  enableAiNotes = true,
  omitEnvironment = false,
  scope = 'AIInternal TelephonySessions',
}: {
  enableAiNotes?: boolean;
  omitEnvironment?: boolean;
  scope?: string;
} = {}) =>
  Object.assign(Object.create(AppFeatures.prototype), {
    _environment: omitEnvironment ? undefined : { enableAiNotes },
    _auth: { token: { scope } },
  }) as AppFeatures;

describe('AppFeatures.enabledAIInternal', () => {
  const originalTheme = process.env.THEME_SYSTEM;
  const originalBuildEnvironment = process.env.BUILD_ENVIRONMENT;

  beforeEach(() => {
    process.env.THEME_SYSTEM = 'spring-ui';
    process.env.BUILD_ENVIRONMENT = 'dev';
  });

  afterEach(() => {
    process.env.THEME_SYSTEM = originalTheme;
    process.env.BUILD_ENVIRONMENT = originalBuildEnvironment;
  });

  it('returns false outside production when AI notes are disabled', () => {
    expect(createAppFeatures({ enableAiNotes: false }).enabledAIInternal).toBe(
      false,
    );
  });

  it('returns false in production the local switch is off', () => {
    process.env.BUILD_ENVIRONMENT = 'prod';

    expect(createAppFeatures({ enableAiNotes: false }).enabledAIInternal).toBe(
      false,
    );
  });

  it('does not disable AI notes when Environment is not injected', () => {
    expect(createAppFeatures({ omitEnvironment: true }).enabledAIInternal).toBe(
      true,
    );
  });

  it('returns true when AI notes are enabled and both scopes are present', () => {
    expect(createAppFeatures().enabledAIInternal).toBe(true);
  });

  it.each(['AIInternal', 'TelephonySessions'])(
    'returns false when %s scope is missing',
    (missingScope) => {
      const scope = 'AIInternal TelephonySessions'
        .replace(missingScope, '')
        .trim();

      expect(createAppFeatures({ scope }).enabledAIInternal).toBe(false);
    },
  );

  it('returns false when the theme is not spring-ui', () => {
    process.env.THEME_SYSTEM = 'juno';

    expect(createAppFeatures().enabledAIInternal).toBe(false);
  });
});
