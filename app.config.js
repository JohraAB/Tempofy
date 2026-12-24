export default ({ config }) => {
    // Sentry DSN for crash reporting, read in App.tsx. A DSN is not a secret:
    // set SENTRY_DSN in the build environment, or put it in app.json under
    // extra.sentryDsn. With no DSN the key is left out and Sentry stays off.
    const sentryDsn = process.env.SENTRY_DSN || config.extra?.sentryDsn;

    // The Apple Watch app (targets/watch) is only built when TEMPOFY_WATCH_APP
    // is 1. Its bundle identifier has to be registered with Apple first: until
    // then a signed build that holds it fails. See targets/watch/README.md.
    const plugins = process.env.TEMPOFY_WATCH_APP === "1"
        ? [...config.plugins, ["@bacons/apple-targets", { appleTeamId: "56DM4V522S" }]]
        : config.plugins;

    return {
        ...config,
        plugins,
        android: {
            ...config.android,
            // EAS provides the path via env (file secret); fall back to the
            // gitignored file in the repo root for local builds.
            googleServicesFile: process.env.GOOGLE_SERVICES_JSON || "./google-services.json"
        },
        ios: {
            ...config.ios,
            googleServicesFile: process.env.GOOGLESERVICE_INFO_PLIST || "./GoogleService-Info.plist"
        },
        extra: {
            ...config.extra,
            ...(sentryDsn ? { sentryDsn } : {})
        },
    };
};
