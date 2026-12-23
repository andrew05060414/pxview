import { DeviceEventEmitter } from 'react-native';
import { apply, put } from 'redux-saga/effects';
import { addError } from '../actions/error';
import pixiv from '../helpers/apiClient';

// Quick taps can leave several requests open for one item, so the entities
// reducer has to know which of them an answer belongs to.
export const answerTo = (request, answer) => ({
  ...answer,
  meta: { request },
});

export function* handleFlagFailure(request, failure, err, message) {
  yield put(answerTo(request, failure));
  yield put(addError(err));
  yield apply(DeviceEventEmitter, DeviceEventEmitter.emit, [
    'showToast',
    message,
  ]);
}

function* isAlreadyRemoved(err, fetchDetail, id) {
  // Pixiv answers with an error object, a failed connection throws a string.
  if (!err || !err.error) {
    return false;
  }
  try {
    const response = yield apply(pixiv, fetchDetail, [id]);
    const { is_bookmarked: isBookmarked, is_followed: isFollowed } =
      response.bookmark_detail || response.follow_detail;
    return (isBookmarked ?? isFollowed) === false;
  } catch (_err) {
    return false;
  }
}

/**
 * Pixiv may refuse a removal because nothing is left to remove, e.g. when the
 * answer to an earlier one got lost. Putting the flag back would then leave
 * the item bookmarked or followed on screen, so ask Pixiv first.
 *
 * Adding needs no such check: editing an existing bookmark or follow sends
 * the same request, so Pixiv accepts it for items that already have one.
 */
export function* handleRemovalFailure(
  request,
  failure,
  err,
  message,
  fetchDetail,
  id,
) {
  if (yield* isAlreadyRemoved(err, fetchDetail, id)) {
    yield put({ ...failure, meta: { request, saved: false } });
    return;
  }
  yield* handleFlagFailure(request, failure, err, message);
}
