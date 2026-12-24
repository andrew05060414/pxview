# 小说阅读进度

**第一版：** 2026-04-07，只记页码。
**第二版：** 2026-12-23，记到页内的位置。退出阅读页、切到后台或进程被杀后再打开同一篇小说，直接显示上次停下的地方。

**相关文件：**
- `src/common/helpers/novelReadingPosition.js`：位置的计算和范围限制
- `src/components/NovelViewer.js`（`NovelPage`）：测量、恢复、保持位置
- `src/screens/Shared/NovelReader.js`：各页的位置，写入 redux
- `src/common/reducers/readingProgress.js`：保存的格式
- `src/common/store/configureStore.js`：切到后台时立即写盘

---

## 保存的内容

```js
readingProgress = {
  12345678: { page: 3, block: 12, offset: 0.41 },
  87654321: { page: 0 }, // 停在这一页的顶部
};
```

- `page`：阅读顺序的页码，从 0 开始，与左右翻页方向无关。
- `block`：屏幕顶边所在的文本块（`NovelPage` 列表里的一行）。
- `offset`：顶边在这个块里的比例，0 到 1。

不存像素，因为字号、行距、窗口宽度一变像素就失效。

旧格式 `{ page }` 和更早的 `{ pageIndex }`（列表下标）仍然可用，打开后在那一页的顶部。读者移动之前不会改写旧记录。

## 什么时候保存

- 滚动停下：松手后没有惯性、惯性结束、松开滑块
- 换页、点页内链接
- 应用离开前台（`inactive` / `background`）
- 退出阅读页

滚动过程中不保存，位置没变也不 dispatch。相邻的页也已挂载，但只有当前显示的页会写入。

切到后台时，store 的监听器比阅读页的先注册，所以 `persistor.flush()` 推迟到一个 microtask 里，等同一事件的其他监听器都执行完再写盘。不能改用定时器：Android 在后台不执行 JS 定时器。

## 怎么恢复

1. 从开头到目标块（再多 10 块）逐批渲染，每批 20 块。行高只有渲染后才知道，所以上面的块不能跳过。期间正文透明，显示 `Loader`。
2. 每行的 `onLayout`（`NovelBlockCell`）给出真实的 `y` 和高度，全部量到后滚到 `y + offset * height`。
3. 收到位置正确的滚动事件后显示正文。Android 可能在新布局挂载之前执行滚动而被截断，也可能丢掉滚动事件，所以每 80 ms 重试一次，直到收到位置正确的事件，最多约 5 秒。次数不能减少：慢的设备挂载一批块要几百毫秒，这期间的滚动命令全部会被截断。
4. 半秒后把多渲染的块还给列表。这时如果屏幕上的块没有渲染（`checkList`，例如上方很多图片同时加载，列表用了旧高度），也换一个新列表。
5. 5 秒还没到位（`RESTORE_TIME_LIMIT`）也会显示正文，并继续重试，直到读者开始滚动或次数用完。

恢复期间不会保存，所以加载失败、中途退出都不会把原来的记录冲成 0。

显示正文不等于到位，只有位置正确的滚动事件才算到位（`isAnchorReached`）。没到位时读者就开始滚动，原来的记录先保留（`partRead`）：

- 从那时起净滚动满一屏，才算在别处继续读，之后照常保存。不足两屏的短页按可滚动距离的一半算，但至少 40 px。iOS 拉过头再弹回的部分不算。
- 拖动滑块、点页内链接是读者自己选的位置，立即替换，之后照常保存。
- 两次滚动事件之间移动一屏以上的，当作迟到的滚动命令，从落点重新计数，所以落点本身不会被保存。

## 锚点

`NovelPage.anchor` 是要保持在屏幕顶边的位置。打开时是保存的位置，每次滚动停下后换成新位置。只要布局有变化（例如上方图片晚加载），`keepAnchor` 就把它放回顶边。读者拖动正文或滑块时锚点为 `null`，只点一下不会清掉。拖动后净滚动为 0 时沿用原来的锚点（`releasedAnchor`）：图片还没有尺寸时，页面可能短得放不到那个位置，iOS 上仍能拉动。

字号、行距或窗口宽度变化时（设置、旋转、折叠屏），`restartList` 换一个新的 `FlatList`，按打开小说的方式回到锚点，期间短暂显示 `Loader`。不能沿用旧列表：`VirtualizedList` 会记住已卸载的行的旧高度，并靠它们判断要渲染哪些行，全部行高变化后会选错，屏幕上出现别的段落或空白。

页内链接会给目标页一个新的 `openPosition`，从那一页的顶部开始。

## 已知限制

- 改字号后，块内的位置是按比例算的，可能差几行。
- 上方图片晚加载时，正文可能先动一下再放回，约一两帧。
- 滚动中直接退出，位置最多差最后 64 ms 的滚动。
- 作者删减后：页没了就打开最后一页的顶部，块没了就到那一页的末尾。

## 排查

- 没有恢复：先看 `store.getState().readingProgress[novelId]`。没有 `block` 说明停在页顶，或者没有保存。
- 一直转圈到 5 秒：有块没量到高度，看 `NovelPage` 的 `measuredCount` 停在哪一块。
- 正文停在页顶，但记录还在：滚动命令没有生效，看 `isAnchorReached` 和 `requestedScrollY`。
- 位置不对：比较 `blockLayouts[block]`、`scrollY` 和 `getAnchorScrollY()`。
- 重启后丢失：确认 `persistConfig.whitelist` 里有 `readingProgress`。

测试：`__tests__/screens/NovelReaderPlace.spec.js`（模拟两个平台的布局、滚动事件和命令顺序）、`NovelReaderProgress.spec.js`、`__tests__/helpers/novelReadingPosition.spec.js`、`__tests__/store/safeFileStorage.spec.js`。
