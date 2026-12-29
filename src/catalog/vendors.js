// Third-party tools a page can load, and what each one is used for.
// `match` is tested against the request host and path, never against page text.

export const VENDORS = [
  // Experiments and feature flags: decide which version of a feature you get.
  { name: 'Optimizely', job: 'experiments', match: /(^|\.)optimizely\.com\// },
  { name: 'LaunchDarkly', job: 'experiments', match: /(^|\.)launchdarkly\.com\// },
  { name: 'Statsig', job: 'experiments', match: /(^|\.)(statsig\.com|statsigapi\.net|featuregates\.org|featureassets\.org|prodregistryv2\.org)\// },
  { name: 'Split', job: 'experiments', match: /(^|\.)split\.io\// },
  { name: 'GrowthBook', job: 'experiments', match: /(^|\.)growthbook\.io\/|\/api\/features\/sdk-/ },
  { name: 'Eppo', job: 'experiments', match: /(^|\.)(geteppo\.com|eppo\.cloud)\// },
  { name: 'VWO', job: 'experiments', match: /(^|\.)visualwebsiteoptimizer\.com\// },
  { name: 'AB Tasty', job: 'experiments', match: /(^|\.)abtasty\.com\// },
  { name: 'Convert', job: 'experiments', match: /(^|\.)convertexperiments\.com\// },
  { name: 'Kameleoon', job: 'experiments', match: /(^|\.)kameleoon\.(eu|com|io)\// },
  { name: 'Amplitude Experiment', job: 'experiments', match: /(^|\.)(api\.)?lab\.(eu\.)?amplitude\.com\// },

  // Personalisation: change content, offers or product order per visitor.
  { name: 'Adobe Target', job: 'personalisation', match: /(^|\.)tt\.omtrdc\.net\// },
  { name: 'Dynamic Yield', job: 'personalisation', match: /(^|\.)dynamicyield\.com\// },
  { name: 'Monetate', job: 'personalisation', match: /(^|\.)monetate\.net\// },
  { name: 'Bloomreach', job: 'personalisation', match: /(^|\.)(exponea\.com|bloomreach\.(com|co|cloud)|brsrvr\.com|brcdn\.com)\// },
  { name: 'Nosto', job: 'personalisation', match: /(^|\.)nosto\.com\// },
  { name: 'Mutiny', job: 'personalisation', match: /(^|\.)mutinycdn\.com\// },

  // Customer data platforms: join events into one profile and build audiences.
  { name: 'Segment', job: 'customer profiles', match: /(^|\.)segment\.(com|io)\// },
  { name: 'mParticle', job: 'customer profiles', match: /(^|\.)mparticle\.com\// },
  { name: 'Tealium', job: 'customer profiles', match: /(^|\.)(tealiumiq\.com|tiqcdn\.com)\// },
  { name: 'RudderStack', job: 'customer profiles', match: /(^|\.)(rudderstack\.com|rudderlabs\.com)\// },
  { name: 'Adobe Experience Cloud', job: 'customer profiles', match: /(^|\.)(demdex\.net|adobedc\.net)\// },
  { name: '6sense', job: 'customer profiles', match: /(^|\.)6sc\.co\// },
  { name: 'Demandbase', job: 'customer profiles', match: /(^|\.)(demandbase\.com|company-target\.com)\// },
  { name: 'Clearbit', job: 'customer profiles', match: /(^|\.)(clearbit\.com|clearbitjs\.com|clearbitscripts\.com)\// },

  // Analytics: record what you do.
  { name: 'Google Analytics', job: 'analytics', match: /(^|\.)(google-analytics\.com|analytics\.google\.com)\/|\/g\/collect/ },
  { name: 'Amplitude', job: 'analytics', match: /(^|\.)amplitude\.com\// },
  { name: 'Mixpanel', job: 'analytics', match: /(^|\.)(mixpanel\.com|mxpnl\.com)\// },
  { name: 'PostHog', job: 'analytics', match: /(^|\.)posthog\.com\// },
  { name: 'Heap', job: 'analytics', match: /(^|\.)(heapanalytics\.com|heap-api\.com)\// },
  { name: 'Adobe Analytics', job: 'analytics', match: /(^|\.)(omtrdc\.net|2o7\.net)\// },
  { name: 'Snowplow', job: 'analytics', match: /\/com\.snowplowanalytics\./ },
  { name: 'Hotjar', job: 'session recording', match: /(^|\.)(hotjar\.com|hotjar\.io)\// },
  { name: 'FullStory', job: 'session recording', match: /(^|\.)fullstory\.com\// },
  { name: 'Microsoft Clarity', job: 'session recording', match: /(^|\.)clarity\.ms\// },
  { name: 'Contentsquare', job: 'session recording', match: /(^|\.)contentsquare\.(net|com)\// },
  { name: 'Quantum Metric', job: 'session recording', match: /(^|\.)quantummetric\.com\// },

  // Messaging: bring you back after you leave.
  { name: 'Braze', job: 'come-back messages', match: /(^|\.)(braze\.(com|eu)|appboycdn\.com)\// },
  { name: 'Iterable', job: 'come-back messages', match: /(^|\.)iterable\.com\// },
  { name: 'Klaviyo', job: 'come-back messages', match: /(^|\.)klaviyo\.com\// },
  { name: 'Attentive', job: 'come-back messages', match: /(^|\.)(attn\.tv|attentivemobile\.com)\// },
  { name: 'OneSignal', job: 'come-back messages', match: /(^|\.)onesignal\.com\// },
  { name: 'Customer.io', job: 'come-back messages', match: /(^|\.)customer\.io\// },
  { name: 'CleverTap', job: 'come-back messages', match: /(^|\.)(clevertap\.com|clevertap-prod\.com|wzrkt\.com)\// },
  { name: 'MoEngage', job: 'come-back messages', match: /(^|\.)moengage\.com\// },
  { name: 'HubSpot', job: 'come-back messages', match: /(^|\.)(hs-scripts\.com|hs-analytics\.net|hsforms\.com|hubspot\.com)\// },
  { name: 'Marketo', job: 'come-back messages', match: /(^|\.)(marketo\.net|mktoresp\.com)\// },

  // Ad networks: build audiences and follow you to other sites.
  { name: 'Meta Pixel', job: 'ad audiences', match: /(^|\.)connect\.facebook\.net\/|(^|\.)facebook\.com\/tr/ },
  { name: 'Google Ads', job: 'ad audiences', match: /(^|\.)(doubleclick\.net|googleadservices\.com|googlesyndication\.com)\// },
  { name: 'TikTok Pixel', job: 'ad audiences', match: /(^|\.)analytics\.tiktok\.com\// },
  { name: 'LinkedIn Insight', job: 'ad audiences', match: /(^|\.)(ads\.linkedin\.com|snap\.licdn\.com)\// },
  { name: 'Pinterest Tag', job: 'ad audiences', match: /(^|\.)(ct\.pinterest\.com|pinimg\.com\/ct)\// },
  { name: 'Snap Pixel', job: 'ad audiences', match: /(^|\.)(sc-static\.net|tr\.snapchat\.com)\// },
  { name: 'Reddit Pixel', job: 'ad audiences', match: /(^|\.)redditstatic\.com\/ads|(^|\.)alb\.reddit\.com\// },
  { name: 'Criteo', job: 'ad audiences', match: /(^|\.)criteo\.(com|net)\// },
  { name: 'Microsoft Ads', job: 'ad audiences', match: /(^|\.)bat\.bing\.com\// },

  // Search and recommendations: score and order what you see.
  { name: 'Algolia', job: 'ranking', match: /(^|\.)(algolia\.net|algolianet\.com|algolia\.io)\// },
  { name: 'Constructor', job: 'ranking', match: /(^|\.)cnstrc\.com\// },
  { name: 'Coveo', job: 'ranking', match: /(^|\.)coveo\.com\// },
  { name: 'Searchspring', job: 'ranking', match: /(^|\.)searchspring\.(net|io)\// },
  { name: 'Klevu', job: 'ranking', match: /(^|\.)(klevu\.com|ksearchnet\.com)\// },
  { name: 'Typesense', job: 'ranking', match: /(^|\.)typesense\.net\// },
  { name: 'Recombee', job: 'ranking', match: /(^|\.)recombee\.com\// },
  { name: 'Taboola', job: 'ranking', match: /(^|\.)taboola\.com\// },
  { name: 'Outbrain', job: 'ranking', match: /(^|\.)outbrain\.com\// },

  // Mostly seen inside phone apps.
  { name: 'Firebase Remote Config', job: 'experiments', match: /(^|\.)firebaseremoteconfig(realtime)?\.googleapis\.com\// },
  { name: 'Firebase Analytics', job: 'analytics', match: /(^|\.)(app-measurement\.com|app-analytics-services(-att)?\.com|firebaselogging(-pa)?\.googleapis\.com)\// },
  { name: 'Firebase Installations', job: 'install IDs', match: /(^|\.)firebaseinstallations\.googleapis\.com\// },
  { name: 'Crashlytics', job: 'crash reports', match: /(^|\.)crashlytics(reports-pa\.googleapis)?\.com\// },
  { name: 'Sentry', job: 'crash reports', match: /(^|\.)sentry\.io\// },
  { name: 'Bugsnag', job: 'crash reports', match: /(^|\.)bugsnag\.com\// },
  { name: 'Datadog', job: 'crash reports', match: /(^|\.)(datadoghq\.(com|eu)|browser-intake-datadoghq\.com)\// },
  { name: 'New Relic', job: 'crash reports', match: /(^|\.)(newrelic\.com|nr-data\.net)\// },
  { name: 'Embrace', job: 'crash reports', match: /(^|\.)emb-api\.com\// },
  { name: 'Instabug', job: 'crash reports', match: /(^|\.)instabug\.com\// },
  { name: 'AppsFlyer', job: 'install tracking', match: /(^|\.)(appsflyer(sdk)?\.com|onelink\.me)\// },
  { name: 'Adjust', job: 'install tracking', match: /(^|\.)adjust\.(com|net\.in|world)\// },
  { name: 'Branch', job: 'install tracking', match: /(^|\.)(branch\.io|app\.link)\// },
  { name: 'Kochava', job: 'install tracking', match: /(^|\.)kochava\.com\// },
  { name: 'Singular', job: 'install tracking', match: /(^|\.)singular\.net\// },
  { name: 'Airbridge', job: 'install tracking', match: /(^|\.)airbridge\.io\// },
  { name: 'Meta SDK', job: 'ad audiences', match: /(^|\.)graph\.facebook\.com\/|(^|\.)facebook\.com\/adnw/ },
  { name: 'AppLovin', job: 'ads', match: /(^|\.)(applovin\.com|applvn\.com)\// },
  { name: 'Unity Ads', job: 'ads', match: /(^|\.)unity(3d|ads)\.(com|unity3d\.com)\// },
  { name: 'ironSource', job: 'ads', match: /(^|\.)(supersonicads\.com|ironsrc\.(com|mobi)|is\.com)\// },
  { name: 'Vungle', job: 'ads', match: /(^|\.)vungle\.com\// },
  { name: 'InMobi', job: 'ads', match: /(^|\.)inmobi(cdn)?\.(com|net)\// },
  { name: 'Mintegral', job: 'ads', match: /(^|\.)(mintegral\.(com|net)|rayjump\.com)\// },
  { name: 'Pangle', job: 'ads', match: /(^|\.)(pangle\.io|pangleglobal\.com|byteoversea\.com)\// },
  { name: 'Chartboost', job: 'ads', match: /(^|\.)chartboost\.com\// },
  { name: 'Amazon Ads', job: 'ads', match: /(^|\.)amazon-adsystem\.com\// },
  { name: 'Leanplum', job: 'come-back messages', match: /(^|\.)leanplum\.com\// },
  { name: 'Airship', job: 'come-back messages', match: /(^|\.)(urbanairship\.com|asnapieu\.com)\// },
  { name: 'Matomo', job: 'analytics', match: /\/(matomo|piwik)\.php/ },
  { name: 'Wikimedia events', job: 'analytics', match: /(^|\.)intake-(analytics|logging)\.wikimedia\.org\// },
];

export function vendorFor(url) {
  try {
    const u = new URL(url);
    return VENDORS.find((v) => v.match.test(`${u.hostname}${u.pathname}`)) || null;
  } catch {
    return null;
  }
}
