// Real ProseMirror editor for the chat replicas (bundled to pm.bundle.js by scripts/build-fixtures.mjs).
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { history } from 'prosemirror-history';

window.createEditor = (mount, { attrs = {}, onEnter }) => {
  const fresh = () => EditorState.create({ schema, plugins: [history(), keymap({ Enter: () => { onEnter(); return true; } }), keymap(baseKeymap)] });
  const view = new EditorView(mount, { state: fresh(), attributes: attrs });
  return {
    view,
    text: () => view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n'),
    clear: () => view.updateState(fresh()),
  };
};
