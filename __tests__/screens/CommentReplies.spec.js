import React, { useState } from 'react';
import renderer, { act } from 'react-test-renderer';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import createSagaMiddleware from 'redux-saga';
import { Provider } from 'react-redux';
import { CommonActions, StackRouter } from '@react-navigation/native';
import { SCREENS } from '../../src/common/constants';

jest.mock('../../src/common/helpers/apiClient', () => ({
  __esModule: true,
  default: {
    illustCommentsV3: jest.fn(),
    illustCommentRepliesV2: jest.fn(),
    illustAddComment: jest.fn(),
    novelCommentsV3: jest.fn(),
    novelCommentRepliesV2: jest.fn(),
    novelAddComment: jest.fn(),
  },
}));
jest.mock('../../src/components/Localization', () => {
  const ReactLib = require('react');
  const i18n = {
    commentReply: 'Reply',
    commentViewReplies: 'View replies',
    commentWorkAuthor: 'Author',
  };
  return {
    connectLocalization: (Comp) => (props) =>
      ReactLib.createElement(Comp, { ...props, i18n }),
  };
});
jest.mock('react-native-paper', () => {
  const ReactLib = require('react');
  return {
    withTheme: (Comp) => (props) =>
      ReactLib.createElement(Comp, {
        ...props,
        theme: { colors: { background: '#fff', surface: '#fff' } },
      }),
    useTheme: () => ({ colors: { background: '#fff', surface: '#fff' } }),
    Divider: 'Divider',
    Text: 'Text',
    TextInput: 'TextInput',
    FAB: () => null,
  };
});
jest.mock('color', () => jest.fn()); // ES module, only used in dark mode
jest.mock('react-native-vector-icons/FontAwesome', () => () => null);
jest.mock('react-native-loading-spinner-overlay', () => () => null);
jest.mock('../../src/components/PXTouchable', () => 'PXTouchable');
jest.mock('../../src/components/PXThumbnail', () => () => null);
jest.mock('../../src/components/PXThumbnailTouchable', () => () => null);
jest.mock('../../src/components/Loader', () => () => null);

import pixiv from '../../src/common/helpers/apiClient';
import entities from '../../src/common/reducers/entities';
import illustComments from '../../src/common/reducers/illustComments';
import illustCommentReplies from '../../src/common/reducers/illustCommentReplies';
import addIllustComment from '../../src/common/reducers/addIllustComment';
import novelComments from '../../src/common/reducers/novelComments';
import novelCommentReplies from '../../src/common/reducers/novelCommentReplies';
import addNovelComment from '../../src/common/reducers/addNovelComment';
import { watchFetchIllustComments } from '../../src/common/sagas/illustComments';
import { watchFetchIllustCommentReplies } from '../../src/common/sagas/illustCommentReplies';
import { watchAddIllustComment } from '../../src/common/sagas/addIllustComment';
import { watchFetchNovelComments } from '../../src/common/sagas/novelComments';
import { watchFetchNovelCommentReplies } from '../../src/common/sagas/novelCommentReplies';
import { watchAddNovelComment } from '../../src/common/sagas/addNovelComment';
import IllustComments from '../../src/screens/Shared/IllustComments';
import NovelComments from '../../src/screens/Shared/NovelComments';
import ReplyIllustComment from '../../src/screens/Shared/ReplyIllustComment';
import ReplyNovelComment from '../../src/screens/Shared/ReplyNovelComment';

const screens = {
  [SCREENS.IllustComments]: IllustComments,
  [SCREENS.ReplyIllustComment]: ReplyIllustComment,
  [SCREENS.NovelComments]: NovelComments,
  [SCREENS.ReplyNovelComment]: ReplyNovelComment,
};
const routerOptions = {
  routeNames: Object.keys(screens),
  routeParamList: {},
  routeGetIdList: {},
};
const router = StackRouter({});

let navState;
let headerRight;

const Stack = ({ initialRoute }) => {
  const [state, setState] = useState(() => ({
    ...router.getInitialState(routerOptions),
    index: 0,
    routes: [initialRoute],
  }));
  navState = state;
  return state.routes.map((route) => {
    const Screen = screens[route.name];
    const dispatch = (action) =>
      setState((prev) =>
        router.getStateForAction(
          prev,
          { ...action, source: route.key },
          routerOptions,
        ),
      );
    const navigation = {
      dispatch,
      navigate: (...args) => dispatch(CommonActions.navigate(...args)),
      setParams: (params) => dispatch(CommonActions.setParams(params)),
      setOptions: (options) => {
        headerRight = options.headerRight;
      },
    };
    return <Screen key={route.key} navigation={navigation} route={route} />;
  });
};

const comment = (id, userId, text, extra) => ({
  id,
  comment: text,
  date: '2026-12-01T00:00:00+09:00',
  user: {
    id: userId,
    name: `user${userId}`,
    profile_image_urls: { medium: 'https://i.pximg.net/a.jpg' },
  },
  ...extra,
});

describe.each([
  ['illust', SCREENS.IllustComments, SCREENS.ReplyIllustComment],
  ['novel', SCREENS.NovelComments, SCREENS.ReplyNovelComment],
])('replying to a reply in %s comments', (type, commentsScreen, replyScreen) => {
  let tree;

  const settle = (fn = () => {}) =>
    act(async () => {
      fn();
      await new Promise((resolve) => setImmediate(resolve));
    });
  const texts = () =>
    tree.root.findAllByType('Text').map(({ props }) => props.children);
  const buttons = (label) =>
    tree.root
      .findAllByType('PXTouchable')
      .filter((button) =>
        button
          .findAllByType('Text')
          .some(({ props }) => props.children === label),
      );

  beforeEach(async () => {
    const replies = [comment(20, 99, 'first reply')];
    pixiv[`${type}CommentsV3`].mockImplementation(async () => ({
      comments: [comment(10, 1, 'a comment', { has_replies: true })],
    }));
    pixiv[`${type}CommentRepliesV2`].mockImplementation(async () => ({
      comments: [...replies],
    }));
    pixiv[`${type}AddComment`].mockReset().mockImplementation(async (id, text) => {
      if (!id) {
        throw new Error(`${type}_id required`);
      }
      replies.unshift(comment(30, 5, text));
    });

    const saga = createSagaMiddleware();
    const store = createStore(
      combineReducers({
        entities,
        illustComments,
        illustCommentReplies,
        addIllustComment,
        novelComments,
        novelCommentReplies,
        addNovelComment,
        auth: () => ({
          user: { id: 5, mail_address: 'a@b.c', is_mail_authorized: true },
        }),
        verificationEmail: () => ({ loading: false }),
      }),
      applyMiddleware(saga),
    );
    [
      watchFetchIllustComments,
      watchFetchIllustCommentReplies,
      watchAddIllustComment,
      watchFetchNovelComments,
      watchFetchNovelCommentReplies,
      watchAddNovelComment,
    ].forEach((watcher) => saga.run(watcher));

    await settle(() => {
      tree = renderer.create(
        <Provider store={store}>
          <Stack
            initialRoute={{
              key: 'comments-1',
              name: commentsScreen,
              params: { [`${type}Id`]: 888, authorId: 99 },
            }}
          />
        </Provider>,
      );
    });
  });

  afterEach(() => settle(() => tree.unmount()));

  test('posts the reply and shows it in the thread', async () => {
    await settle(() => buttons('View replies')[0].props.onPress());
    expect(texts()).toContain('first reply');

    // The first button belongs to the comment, the second to its reply.
    await settle(() => buttons('Reply')[1].props.onPress());
    expect(navState.routes.at(-1)).toMatchObject({
      name: replyScreen,
      params: { [`${type}Id`]: 888, authorId: 99, commentItem: { id: 20 } },
    });

    await settle(() =>
      tree.root.findByType('TextInput').props.onChangeText('second reply'),
    );
    await settle(() => headerRight().props.onPress());
    expect(pixiv[`${type}AddComment`]).toHaveBeenCalledWith(
      888,
      'second reply',
      20,
    );
    expect(navState.routes).toEqual([
      expect.objectContaining({
        key: 'comments-1',
        params: {
          [`${type}Id`]: 888,
          authorId: 99,
          reload: false,
          fromId: null,
        },
      }),
    ]);

    await settle(() => buttons('View replies')[0].props.onPress());
    expect(texts()).toEqual(
      expect.arrayContaining(['second reply', 'first reply']),
    );
  });
});
