// The foot of the page: contact details and the letter form. The form sends nothing itself:
// it prepares a draft and hands it to the visitor's own mail program.

import { createElement as h, useLayoutEffect, useRef, useState } from '../vendor/react.js?v=8152baac9846';
import { Use } from './icons.js?v=6b26e8b36b10';
import { fill } from './util.js?v=6b26e8b36b10';
import { Tr } from './lang.js?v=6b26e8b36b10';

const FIELDS = ['sender', 'reply', 'message'];
const LABEL = { sender: 'form.name', reply: 'form.email', message: 'form.message' };
const ERROR = { sender: 'form.nameError', reply: 'form.emailError', message: 'form.messageError' };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function Contact({ t, page, email }) {
  const refs = { sender: useRef(null), reply: useRef(null), message: useRef(null) };
  const readyRef = useRef(null);
  const outputRef = useRef(null);
  // undefined: not checked yet. true or false once the field has been checked.
  const [invalid, setInvalid] = useState({});
  const [draft, setDraft] = useState(null);
  // Where to take the visitor after a submit, once the messages or the draft are on the page:
  // the first field in error, or the prepared draft.
  const [move, setMove] = useState(null);

  useLayoutEffect(() => {
    if (!move) return;
    if (move.to === 'draft') {
      readyRef.current.focus({ preventScroll: true });
      outputRef.current.scrollIntoView({ block: 'start' });
    } else {
      refs[move.to].current.focus({ preventScroll: true });
      refs[move.to].current.scrollIntoView({ block: 'center' });
    }
  }, [move]);

  const isInvalid = (name) => {
    const input = refs[name].current;
    return !input.value.trim() || !input.validity.valid || (input.type === 'email' && !EMAIL.test(input.value));
  };

  const onInput = (name) => () => {
    setDraft(null);
    if (invalid[name] !== undefined) setInvalid((cur) => ({ ...cur, [name]: isInvalid(name) }));
  };

  const onSubmit = (e) => {
    e.preventDefault();
    const next = Object.fromEntries(FIELDS.map((name) => [name, isInvalid(name)]));
    setInvalid(next);
    const first = FIELDS.find((name) => next[name]);
    if (first) { setMove({ to: first }); return; }
    const [name, address, body] = FIELDS.map((f) => refs[f].current.value.trim());
    setDraft(`${body}\n\n${name}\n${address}`);
    setMove({ to: 'draft' });
  };

  const field = (name, props) => h(name === 'message' ? 'textarea' : 'input', {
    disabled: true, id: name, ref: refs[name], required: true, 'aria-describedby': `${name}Error`,
    'aria-invalid': invalid[name] === undefined ? undefined : String(invalid[name]),
    onInput: onInput(name), ...props,
  });
  const error = (name) => h('small', { id: `${name}Error` }, h(Tr, null, invalid[name] ? t[ERROR[name]] : ''));
  const mailto = draft == null ? undefined
    : `mailto:${email}?subject=${encodeURIComponent(t['form.subject'])}&body=${encodeURIComponent(draft.replaceAll('\n', '\r\n'))}`;

  return h('footer', { id: 'contact' },
    h('h2', { className: 'label' }, h(Tr, null, t['nav.contact'])),
    h('address', { 'aria-label': page.contactNote }, h('a', { id: 'email', href: `mailto:${email}` }, h(Tr, null, email)), h('p', { id: 'address' }, h(Tr, null, page.address))),
    h('a', { href: '#top', className: 'up', 'aria-label': t['ui.top'] }, h(Use, { id: 'arrow' })),
    h('form', { id: 'letter', noValidate: true, 'aria-labelledby': 'write', onSubmit },
      h('h3', { id: 'write' }, h(Tr, null, t['form.title'])),
      h('p', { id: 'instructions' }, h(Tr, null, t['form.instructions'])),
      h('div', { className: 'fields' },
        h('div', null, h('label', { htmlFor: 'sender' }, h(Tr, null, t[LABEL.sender])), field('sender', { autoComplete: 'name', maxLength: 100 }), error('sender')),
        h('div', null, h('label', { htmlFor: 'reply' }, h(Tr, null, t[LABEL.reply])), field('reply', { type: 'email', autoComplete: 'email', maxLength: 254 }), error('reply'))),
      h('label', { htmlFor: 'message' }, h(Tr, null, t[LABEL.message])), field('message', { rows: 4 }), error('message'),
      h('button', { className: 'action', type: 'submit', disabled: true }, h('span', null, h(Tr, null, t['form.prepare'])), h(Use, { id: 'arrow' })),
      h('div', { id: 'output', ref: outputRef, hidden: draft == null },
        h('p', { id: 'ready', ref: readyRef, tabIndex: -1 }, h(Tr, null, fill(t['form.ready'], { email }))),
        h('textarea', { id: 'draft', readOnly: true, rows: 5, 'aria-label': t['form.draft'], value: draft ?? '' }),
        h('a', { id: 'handoff', href: mailto }, h(Tr, null, t['form.openMail'])))),
    h('div', { className: 'end' }, h('span', null, h(Tr, null, page.footerNote))));
}
