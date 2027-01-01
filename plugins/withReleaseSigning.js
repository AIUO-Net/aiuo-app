const {
  withAppBuildGradle,
  withGradleProperties,
  withXcodeProject,
} = require('expo/config-plugins');

const RELEASE_SIGNING_MARKER = '// @aiuo-release-signing';
const ABI_SPLITS_MARKER = '// @aiuo-abi-splits';

function parseBuildNumber(raw) {
  if (!raw) return null;
  const parsed = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid APP_BUILD_NUMBER: "${raw}". Expected a positive integer.`);
  }
  return parsed;
}

function normalizeVersion(raw) {
  if (!raw) return null;
  return String(raw).trim().replace(/^v/, '');
}

function quoteXcodeValue(value) {
  return `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function configureAndroidSigning(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning only supports Groovy android/app/build.gradle');
    }

    let contents = mod.modResults.contents;
    if (contents.includes(RELEASE_SIGNING_MARKER)) {
      return mod;
    }

    const releaseSigningBlock = `        release {
            ${RELEASE_SIGNING_MARKER}
            def envStoreFile = System.getenv("ANDROID_KEYSTORE_PATH")
            def propStoreFile = findProperty("AIUO_UPLOAD_STORE_FILE")
            if (envStoreFile) {
                storeFile file(envStoreFile)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            } else if (propStoreFile) {
                storeFile file(propStoreFile)
                storePassword findProperty("AIUO_UPLOAD_STORE_PASSWORD")
                keyAlias findProperty("AIUO_UPLOAD_KEY_ALIAS")
                keyPassword findProperty("AIUO_UPLOAD_KEY_PASSWORD")
            }
        }`;

    const debugSigningPattern = /(signingConfigs\s*\{[\s\S]*?debug\s*\{[\s\S]*?\n\s*\})/;
    if (!debugSigningPattern.test(contents)) {
      throw new Error('Could not find signingConfigs.debug block in android/app/build.gradle');
    }
    contents = contents.replace(debugSigningPattern, `$1\n${releaseSigningBlock}`);

    const releaseBuildTypePattern =
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/;
    if (!releaseBuildTypePattern.test(contents)) {
      throw new Error('Could not find buildTypes.release signingConfig in android/app/build.gradle');
    }

    const releaseSelectionBlock = `def releaseStorePath = System.getenv("ANDROID_KEYSTORE_PATH") ?: findProperty("AIUO_UPLOAD_STORE_FILE")
            def hasReleaseSigning = releaseStorePath != null && file(releaseStorePath).exists()
            if (!hasReleaseSigning && System.getenv("ANDROID_REQUIRE_RELEASE_SIGNING") == "true") {
                throw new GradleException("Release signing is required (ANDROID_REQUIRE_RELEASE_SIGNING=true), but keystore was not found.")
            }
            signingConfig hasReleaseSigning ? signingConfigs.release : signingConfigs.debug`;

    contents = contents.replace(releaseBuildTypePattern, `$1${releaseSelectionBlock}`);
    mod.modResults.contents = contents;
    return mod;
  });
}

function configureAndroidAbiSplits(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('withReleaseSigning only supports Groovy android/app/build.gradle');
    }

    let contents = mod.modResults.contents;
    if (contents.includes(ABI_SPLITS_MARKER)) {
      return mod;
    }

    const packagingBlockPattern =
      /    packagingOptions \{\n        jniLibs \{\n            def enableLegacyPackaging = findProperty\('expo\.useLegacyPackaging'\) \?: 'false'\n            useLegacyPackaging enableLegacyPackaging\.toBoolean\(\)\n        \}\n    \}/;

    if (!packagingBlockPattern.test(contents)) {
      throw new Error('Could not find packagingOptions.jniLibs block in android/app/build.gradle');
    }

    const abiSplitsAndPackagingBlock = `    ${ABI_SPLITS_MARKER}
    def enableSeparateBuildPerCPUArchitecture = (findProperty('android.enableSeparateBuildPerCPUArchitecture') ?: 'false').toBoolean()
    def isBundleTask = gradle.startParameter.taskNames.any { it.toLowerCase().contains('bundle') }
    def enableAbiSplits = enableSeparateBuildPerCPUArchitecture && !isBundleTask
    def splitAbis = (findProperty('reactNativeArchitectures') ?: 'arm64-v8a,armeabi-v7a')
        .split(',')
        .collect { it.trim() }
        .findAll { it }
    splits {
        abi {
            reset()
            enable enableAbiSplits
            universalApk false
            include(*splitAbis)
        }
    }
    packagingOptions {
        jniLibs {
            def enableLegacyPackaging = (findProperty('expo.useLegacyPackaging') ?: 'false').toBoolean() || enableAbiSplits
            useLegacyPackaging enableLegacyPackaging
        }
    }`;

    contents = contents.replace(packagingBlockPattern, abiSplitsAndPackagingBlock);
    mod.modResults.contents = contents;
    return mod;
  });
}

function setGradleProperty(props, key, value) {
  const existing = props.find((item) => item.type === 'property' && item.key === key);
  if (existing) {
    existing.value = value;
  } else {
    props.push({ type: 'property', key, value });
  }
}

function configureGradleProperties(config) {
  return withGradleProperties(config, (mod) => {
    setGradleProperty(mod.modResults, 'org.gradle.jvmargs', '-Xmx4096m -XX:MaxMetaspaceSize=1024m');
    setGradleProperty(mod.modResults, 'android.enableSeparateBuildPerCPUArchitecture', 'true');
    return mod;
  });
}

function configureIosSigning(config) {
  return withXcodeProject(config, (mod) => {
    const project = mod.modResults;
    const projectName = mod.modRequest.projectName;
    const nativeTargets = project.pbxNativeTargetSection();
    const configLists = project.pbxXCConfigurationList();
    const buildConfigs = project.pbxXCBuildConfigurationSection();

    let appTargetUuid = null;
    let appTarget = null;
    for (const [key, value] of Object.entries(nativeTargets)) {
      if (key.endsWith('_comment') || typeof value !== 'object' || !value) continue;
      const name = String(value.name || '').replace(/^"|"$/g, '');
      const productType = String(value.productType || '').replace(/^"|"$/g, '');
      if (name === projectName || productType === 'com.apple.product-type.application') {
        appTargetUuid = key;
        appTarget = value;
        if (name === projectName) break;
      }
    }

    if (!appTarget || !appTargetUuid) {
      return mod;
    }

    const teamId = (process.env.APPLE_TEAM_ID || '').trim();
    const profileSpecifier = (process.env.APPLE_PROVISIONING_PROFILE_SPECIFIER || '').trim();
    const manualSigning =
      process.env.IOS_MANUAL_SIGNING === 'true' || Boolean(profileSpecifier);
    const codeSignIdentity = (process.env.APPLE_CODE_SIGN_IDENTITY || 'Apple Distribution').trim();

    const list = configLists[appTarget.buildConfigurationList];
    if (list && Array.isArray(list.buildConfigurations)) {
      for (const ref of list.buildConfigurations) {
        const cfg = buildConfigs[ref.value];
        if (!cfg || !cfg.buildSettings) continue;

        if (config.version) {
          cfg.buildSettings.MARKETING_VERSION = config.version;
        }
        if (config.ios && config.ios.buildNumber) {
          cfg.buildSettings.CURRENT_PROJECT_VERSION = String(config.ios.buildNumber);
        }
        if (teamId) {
          cfg.buildSettings.DEVELOPMENT_TEAM = teamId;
        }

        const cfgName = String(cfg.name || '').replace(/^"|"$/g, '');
        if (cfgName === 'Release' && manualSigning) {
          cfg.buildSettings.CODE_SIGN_STYLE = 'Manual';
          cfg.buildSettings.CODE_SIGN_IDENTITY = quoteXcodeValue(codeSignIdentity);
          cfg.buildSettings['"CODE_SIGN_IDENTITY[sdk=iphoneos*]"'] =
            quoteXcodeValue(codeSignIdentity);
          if (profileSpecifier) {
            cfg.buildSettings.PROVISIONING_PROFILE_SPECIFIER = quoteXcodeValue(profileSpecifier);
          }
        }
      }
    }

    const pbxProjectSection = project.pbxProjectSection();
    for (const [key, value] of Object.entries(pbxProjectSection)) {
      if (key.endsWith('_comment') || typeof value !== 'object' || !value) continue;
      value.attributes = value.attributes || {};
      value.attributes.TargetAttributes = value.attributes.TargetAttributes || {};
      value.attributes.TargetAttributes[appTargetUuid] =
        value.attributes.TargetAttributes[appTargetUuid] || {};
      if (teamId) {
        value.attributes.TargetAttributes[appTargetUuid].DevelopmentTeam = teamId;
      }
      if (manualSigning) {
        value.attributes.TargetAttributes[appTargetUuid].ProvisioningStyle = 'Manual';
      }
    }

    return mod;
  });
}

function withReleaseSigning(config) {
  const version = normalizeVersion(process.env.APP_VERSION);
  if (version) {
    config.version = version;
  }

  const buildNumber = parseBuildNumber(process.env.APP_BUILD_NUMBER);
  if (buildNumber !== null) {
    config.ios = { ...config.ios, buildNumber: String(buildNumber) };
    config.android = { ...config.android, versionCode: buildNumber };
  }

  config = configureAndroidSigning(config);
  config = configureAndroidAbiSplits(config);
  config = configureGradleProperties(config);
  config = configureIosSigning(config);
  return config;
}

module.exports = withReleaseSigning;
