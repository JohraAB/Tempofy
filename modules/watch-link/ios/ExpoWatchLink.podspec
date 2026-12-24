Pod::Spec.new do |s|
  s.name           = 'ExpoWatchLink'
  s.version        = '1.0.0'
  s.summary        = 'Talks to the Tempofy app on Apple Watch'
  s.description    = 'Local Expo module: sends the state of the player to the watch and takes its commands, over WatchConnectivity.'
  s.license        = 'MIT'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platform       = :ios, '15.1'
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WatchConnectivity'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
