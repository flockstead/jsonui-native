# Getting started

[日本語](getting-started.md) | English

This guide adds sdui-json-native to an app and draws the first screen from JSON. The other guides are in Japanese; code and JSON in them can be read as is.

## 1. Add the dependency

### iOS (Swift Package Manager)

In Xcode, choose File > Add Package Dependencies…, enter `https://github.com/flockstead/sdui-json-native.git`, and add `SduiNative` to your app target. With `Package.swift`:

```swift
dependencies: [
    .package(url: "https://github.com/flockstead/sdui-json-native.git", from: "0.3.0"),
],
targets: [
    .target(name: "MyApp", dependencies: [.product(name: "SduiNative", package: "sdui-json-native")]),
]
```

Requires iOS 16 or macOS 13 and later. Automated tests run on iOS 27. iOS 16 and 17 build, but behavior on those versions has not been verified, so test on a device if you ship to them.

### Android (Gradle)

The library is on Maven Central.

```kotlin
// app/build.gradle.kts
dependencies {
    implementation("io.github.ryusei1026:sdui-json-native-compose:0.3.0")
}
```

Requires minSdk 24, `compileSdk` 37 or later, Android Gradle Plugin 9.1.0 or later, and Kotlin 2.2.0 or later. The build stops if a version is too old.

## 2. Draw a screen

Start with JSON bundled in the app. Save this as `hello.json`. Each tap increases the number.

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

On iOS, add `hello.json` to the app target. On Android, put it at `app/src/main/assets/hello.json`.

```swift
import SduiNative
import SwiftUI

struct HelloScreen: View {
    // Read and parse only once.
    private static let document = Result {
        guard let url = Bundle.main.url(forResource: "hello", withExtension: "json") else { throw SduiError("hello.json is not bundled") }
        return try SduiDocument.parse(Data(contentsOf: url))
    }

    var body: some View {
        switch Self.document {
        case let .success(document):
            SduiView(document: document)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading) // place the screen from the top left
        case let .failure(error):
            Text(String(describing: error))
        }
    }
}
```

```kotlin
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import io.github.flockstead.sdui.compose.SduiView
import io.github.flockstead.sdui.core.document.SduiDocument

@Composable
fun HelloScreen() {
    val context = LocalContext.current
    // Read and parse only once.
    val document = remember { SduiDocument.parse(context.assets.open("hello.json").use { it.readBytes().decodeToString() }) }
    SduiView(document)
}
```

Show `HelloScreen` as the first screen and run the app. On Android, if your app draws edge to edge (`enableEdgeToEdge()`, or `targetSdk` 35 and later), wrap it as `Box(Modifier.safeDrawingPadding()) { HelloScreen() }` so that it does not overlap the status bar.

Parsing fails only when the text is not valid JSON or the root is not an object. Any other problem, such as an unknown `type`, is added to `issues`, and drawing continues with default values.

## 3. Connect your app

The library never makes HTTP calls and never navigates by itself. Your app provides these. On iOS they are view modifiers; on Android they are parameters of `SduiConfiguration`.

| Role | iOS | Android |
| --- | --- | --- |
| Load `data` and `request` | `.sduiDataFetcher(_:)` | `dataFetcher =` |
| Handle `navigate`, `openURL`, `toast`, `alert`, `track`, `custom` and others | `.sduiActionHandler(_:)` | `actionHandler =` |
| Draw images | `.sduiImageProvider(_:)` | `imageProvider =` |
| Colors, spacing, typography and named styles | `.sduiTheme(_:)` | `theme =` |
| Receive reports about invalid JSON and failed expressions | `.sduiIssueReporter(_:)` | `issueReporter =` |
| Translations for `t(key)` | `.sduiStrings(_:)` | `strings =` |
| Your own native components | `.sduiComponents(_:)` | `components =` |

- **Fetcher.** The `request` object in the JSON is passed to your fetcher unchanged. You decide what it contains; the guides use `endpoint` and `params`. Return the response as a `JsonValue`, or throw `SduiError` to show the error state.
- **Action handler.** `setState`, `if`, `request`, `reload`, `call` and `scrollTo` run inside the library. Other actions reach your handler with their expressions already evaluated. Return "not handled" for the ones you do not support.
- **Images.** Without an image provider, a gray box is drawn.

[One complete screen](complete-example.md) has copy-paste code for all of these on both platforms. It runs without a server.

## 4. Load screens from your server

`SduiScreenView` loads the screen itself through the same fetcher. It can keep a cache and fall back to a bundled screen.

```swift
SduiScreenView(request: ["screen": "home"], cache: SduiMemoryScreenCache(), maxAge: 300, fallback: bundledHome)
    .sduiDataFetcher(APIFetcher(api: api))
```

```kotlin
SduiConfiguration(dataFetcher = remember(api) { ApiFetcher(api) }) {
    SduiScreenView(JsonValue.parse("""{"screen": "home"}"""), cache = screenCache, maxAge = 300.0, fallback = bundledHome)
}
```

`fallback` is the screen JSON as a `JsonValue`, not an `SduiDocument`.

## 5. Next steps (Japanese)

- [Writing screens](writing-screens.md): a tutorial for the JSON format
- [What your app provides](app-responsibilities.md): caching, authentication, themes, localization and navigation in production
- [Custom components](custom-components.md): use your native components from JSON
- [Checking screens](check-screens.md): find mistakes before publishing
- [Specification](../spec/schema-v1.md): the full reference
