# sdui-json-native

[日本語](README.md) | English

A Server-Driven UI (SDUI) library that builds native UI from JSON. One JSON document is rendered with **SwiftUI** on iOS and **Jetpack Compose** on Android. No web view is involved.

> ⚠️ Work in progress. While the version is 0.x, the public API may change between versions. The [getting started guide](docs/guide/getting-started.en.md) is in English; the other guides and the specification are written in Japanese.

The same JSON on both platforms, from the component catalog in the sample apps:

| | Chart | Calendar | Chat | Stretchy header |
| --- | --- | --- | --- | --- |
| iOS | <img src="examples/ios/screenshots/catalog/catalog-chart.png" width="180" alt="iOS: Chart"> | <img src="examples/ios/screenshots/catalog/catalog-calendar.png" width="180" alt="iOS: Calendar"> | <img src="examples/ios/screenshots/catalog/catalog-list-chat.png" width="180" alt="iOS: Chat"> | <img src="examples/ios/screenshots/catalog/catalog-scroll-effect.png" width="180" alt="iOS: Stretchy header"> |
| Android | <img src="examples/android/src/test/screenshots/catalog/catalog-chart.png" width="180" alt="Android: Chart"> | <img src="examples/android/src/test/screenshots/catalog/catalog-calendar.png" width="180" alt="Android: Calendar"> | <img src="examples/android/src/test/screenshots/catalog/catalog-list-chat.png" width="180" alt="Android: Chat"> | <img src="examples/android/src/test/screenshots/catalog/catalog-scroll-effect.png" width="180" alt="Android: Stretchy header"> |

## What it looks like

This is a complete screen. Each tap increases the number.

```json
{
  "version": 1,
  "state": { "count": 0 },
  "body": {
    "type": "column",
    "props": { "padding": 24, "spacing": 16 },
    "children": [
      { "type": "text", "props": { "text": "Hello", "fontSize": 28, "fontWeight": "bold" } },
      { "type": "text", "props": { "text": "Tapped ${state.count} times" } },
      {
        "type": "button",
        "props": { "title": "Tap" },
        "onTap": { "type": "setState", "path": "count", "value": "${state.count + 1}" }
      }
    ]
  }
}
```

Get the JSON from your server, or bundle it with your app, and pass it to `SduiView`.

```swift
import SduiNative

SduiView(document: try SduiDocument.parse(json))
    .sduiDataFetcher(APIFetcher(api: api))     // loads "data" and "request" (the library never makes HTTP calls)
    .sduiActionHandler(Router { route in open(route) }) // navigate, openURL, custom actions, …
```

```kotlin
SduiConfiguration(dataFetcher = fetcher, actionHandler = router) {
    SduiView(remember(json) { SduiDocument.parse(json) })
}
```

`APIFetcher`, `Router`, `fetcher` and `router` are types you write in your app. The [getting started guide](docs/guide/getting-started.en.md) explains them, and [one complete screen](docs/guide/complete-example.md) has code you can copy.

## Features

- **Native components.** Text, images, buttons, lists, grids, pagers, forms, tables, charts and more, drawn with each platform's own UI. Components without styling look like the platform's defaults.
- **State and expressions.** Screens hold their own `state`, read it with `${…}` expressions, and change it with actions such as `setState`, `if` and `request`.
- **Data loading.** Loading, error and empty states, paging and refreshing are part of the format. Networking, authentication and caching stay in your app.
- **Same behavior on both platforms.** Parsing, expressions and actions live in UI-independent cores. The Swift and Kotlin tests read the same tables in `schema/samples/`.
- **Does not crash on bad JSON.** Unknown components and invalid values are skipped or replaced with defaults, and reported to your app.
- **Your design system.** Pass colors, spacing, typography and named styles as a theme, and register your own native components.
- **Tools.** Check screens before publishing, write unit tests for screens in JSON, serve screens from your own Cloudflare account, and let an AI assistant compose screens through an MCP server.

## Installation

### iOS (Swift Package Manager)

In Xcode, choose File > Add Package Dependencies… and enter the URL below, or add it to `Package.swift`.

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/sdui-json-native.git", from: "0.3.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "SduiNative", package: "sdui-json-native")]),
]
```

Requires iOS 16 or macOS 13 and later. Automated tests run on iOS 27. iOS 16 and 17 build, but behavior on those versions has not been verified.

### Android (Maven Central)

```kotlin
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose:0.3.0")
}
```

Requires minSdk 24, `compileSdk` 37 or later, Android Gradle Plugin 9.1.0 or later, and Kotlin 2.2.0 or later. The Kotlin packages start with `io.github.flockstead.sdui`.

Optional modules add navigation bars and transitions (`-compose-navigation`), video (`-compose-video`), Google Maps (`-compose-map`) and SVG images (`-compose-svg`).

## Try the sample app

The sample apps open a catalog with one screen per component.

```sh
# Android
cd kotlin && ./gradlew :example-android:installDebug

# iOS
brew install xcodegen
cd examples/ios && xcodegen generate && open SduiExample.xcodeproj
```

## Documentation

Only the getting started guide is in English so far.

| Document | Contents |
| --- | --- |
| [Getting started](docs/guide/getting-started.en.md) | Add the library and draw the first screen |
| [One complete screen](docs/guide/complete-example.md) | Copy-paste code with data, actions, images and a theme |
| [Writing screens](docs/guide/writing-screens.md) | A tutorial for the JSON format |
| [What your app provides](docs/guide/app-responsibilities.md) | Caching, authentication, themes, localization, navigation |
| [Adding to an existing app](docs/guide/coexistence.md) | UIKit, Fragments, one screen at a time |
| [Custom components](docs/guide/custom-components.md) | Use your native components from JSON |
| [Checking screens](docs/guide/check-screens.md) | Find mistakes before publishing |
| [Composing with AI](docs/guide/ai-compose.md) | Set up the MCP server |
| [Specification](docs/spec/schema-v1.md) | The full reference. The JSON Schema is [`schema/sdui.schema.json`](schema/sdui.schema.json) |
| [Changelog](CHANGELOG.md) | Changes in each version |

## Contributing

Development happens in a private repository, and each release is copied here. We are not accepting pull requests at the moment. Bug reports and suggestions are welcome as issues, in English or Japanese. Report vulnerabilities as described in [SECURITY.md](SECURITY.md): use **Report a vulnerability** in this repository's **Security** tab, not a public issue.

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party material.
