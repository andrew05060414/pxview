import XCTest

// Real touches on the probe app. What it reports ends up in the log of the
// server; only the order of the steps is decided here.
final class ScrollTests: XCTestCase {
  let app = XCUIApplication(bundleIdentifier: "com.utopia.pxviewr")

  override func setUp() {
    continueAfterFailure = true
    XCUIDevice.shared.orientation = .portrait
    app.launch()
    XCTAssert(app.descendants(matching: .any)["short"].waitForExistence(timeout: 60))
  }

  func press(_ name: String, wait: Double = 1) {
    // Not tap() on the element: that asks the scroll views to show it first.
    app.descendants(matching: .any)[name].firstMatch
      .coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    Thread.sleep(forTimeInterval: wait)
  }

  func point(_ x: Double, _ y: Double) -> XCUICoordinate {
    app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y))
  }

  // Left of the camera cutout, where the clock is.
  func tapStatusBar(wait: Double = 1.5) {
    app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: 60, dy: 22)).tap()
    Thread.sleep(forTimeInterval: wait)
  }

  // Rests at the end, so that the list has no momentum.
  func drag(_ from: Double, _ to: Double, wait: Double = 0.4) {
    point(0.5, from).press(
      forDuration: 0.02, thenDragTo: point(0.5, to), withVelocity: 900,
      thenHoldForDuration: 0.3)
    Thread.sleep(forTimeInterval: wait)
  }

  func shot(_ name: String) {
    let picture = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
    picture.name = name
    picture.lifetime = .keepAlways
    add(picture)
  }

  func testBareShort() {
    press("short")
    press("command")
    press("same")
    tapStatusBar()
    tapStatusBar()
    drag(0.6, 0.3)
    tapStatusBar()
    press("late", wait: 3)
    press("clamp", wait: 2)
    press("clamp0", wait: 2)
    press("animated", wait: 1)
    press("command")
    press("interrupt", wait: 0.1)
    tapStatusBar()
  }

  func testBareLong() {
    press("long")
    point(0.5, 0.7).press(
      forDuration: 0.02, thenDragTo: point(0.5, 0.2), withVelocity: 3000,
      thenHoldForDuration: 0)
    Thread.sleep(forTimeInterval: 3)
    tapStatusBar()
    press("command")
    press("late", wait: 3)
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 2)
    shot("landscape")
    drag(0.6, 0.3)
    app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: 200, dy: 5)).tap()
    Thread.sleep(forTimeInterval: 1.5)
  }

  func openReader(_ name: String) {
    press(name, wait: 6.5)
    shot(name)
  }

  func testReaderStatusBar() {
    openReader("readerShort")
    drag(0.7, 0.1, wait: 0)
    tapStatusBar()
    press("release")
    drag(0.7, 0.1)
    tapStatusBar()
  }

  func testReaderLate64() {
    openReader("readerShort")
    drag(0.7, 0.1, wait: 0.3)
    press("release64")
    tapStatusBar()
  }

  func testReaderLate0() {
    openReader("readerShort")
    drag(0.7, 0.1, wait: 0.3)
    press("release0")
    drag(0.7, 0.1)
  }

  func testReaderLong() {
    openReader("readerLong")
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    press("release64")
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    tapStatusBar()
  }

  func testFences() {
    press("fences", wait: 58)
  }

  // Nobody touches the text: the reader tries once more by itself.
  func testReaderUntouched() {
    press("readerShort", wait: 8.5)
    press("release0", wait: 2)
    shot("untouched")
  }

  func testReaderCommandInDrag() {
    openReader("readerShort")
    press("inDrag", wait: 0.3)
    drag(0.6, 0.5, wait: 2)
  }

  func testReaderLandscape() {
    press("readerPages", wait: 3)
    XCUIDevice.shared.orientation = .landscapeLeft
    Thread.sleep(forTimeInterval: 2)
    drag(0.5, 0.1)
    drag(0.5, 0.1)
    shot("reader landscape")
    app.coordinate(withNormalizedOffset: .zero)
      .withOffset(CGVector(dx: 200, dy: 5)).tap()
    Thread.sleep(forTimeInterval: 1.5)
  }

  func testReaderPages() {
    press("readerPages", wait: 3)
    drag(0.7, 0.1)
    drag(0.7, 0.1)
    tapStatusBar()
    shot("pages")
  }
}
