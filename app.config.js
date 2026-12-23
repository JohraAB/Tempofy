export default ({ config }) => {
    // Sentry DSN for crash reporting, read in App.tsx. A DSN is not a secret:
    // set SENTRY_DSN in the build environment, or put it in app.json under
    // extra.sentryDsn. With no DSN the key is left out and Sentry stays off.
    const sentryDsn = process.env.SENTRY_DSN || config.extra?.sentryDsn;

    return {
        ...config,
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
