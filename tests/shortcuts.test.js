import test from 'node:test';
import assert from 'node:assert/strict';
import {shortcutAction} from '../assets/shortcuts.js';

test('shortcuts leave editable fields and modified keystrokes to the browser', () => {
  assert.equal(shortcutAction({key: 'Enter'}, {editing: true, answer: true}), 'submit');
  assert.equal(shortcutAction({key: 'Enter'}, {editing: true}), null);
  assert.equal(shortcutAction({key: '?'}, {editing: true}), null);
  assert.equal(shortcutAction({key: '1'}, {editing: true, answer: true}), null);
  assert.equal(shortcutAction({key: 'n', ctrlKey: true}), null);
  assert.equal(shortcutAction({key: '2', repeat: true}), null);
});
test('shortcuts use clues and advance from the keyboard, and respect open dialogs', () => {
  assert.equal(shortcutAction({key: '1'}), 'hint:1');
  assert.equal(shortcutAction({key: '3'}), 'hint:3');
  assert.equal(shortcutAction({key: 'ArrowRight'}), 'next-question');
  assert.equal(shortcutAction({key: 'N'}), 'next-question');
  assert.equal(shortcutAction({key: '?'}), 'shortcuts');
  assert.equal(shortcutAction({key: 'Escape'}, {dialog: true}), 'close-dialog');
  assert.equal(shortcutAction({key: '2'}, {dialog: true}), null);
});
