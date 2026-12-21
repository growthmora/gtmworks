'use client';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n-client';
import { savedViewMost, type SavedView } from '@/lib/sidebar.mjs';
import { ShellIcon } from '@/components/shell-icon';
import './conversation-saved-views.css';

// The Conversations panel's saved views (#3911): the current Sort, Group, Rows and filters under a name, kept in the
// person's sidebar view on the server (public.sidebar_views, app/api/sidebar/view), at most 20. Listed at the top of the
// view menu, choosing one applies it, and each can be renamed, updated with the current choices or deleted.

export function SavedViewsMenu({ views, close, save, apply, rename, update, remove }: {
 views: readonly SavedView[];
 close: () => void;
 save: () => void;
 apply: (id: string) => void;
 rename: (view: SavedView) => void;
 update: (view: SavedView) => void;
 remove: (view: SavedView) => void;
}) {
 const { t } = useI18n();
 const id = useId();
 const full = views.length >= savedViewMost;
 const act = (run: () => void) => { close(); run(); };
 return <div className="sb-savedviews">
  {!!views.length && <div role="group" aria-labelledby={`${id}-saved`}>
   <div className="menu__label" id={`${id}-saved`}>{t('sbViewSaved')}</div>
   {views.map(view => <div key={view.id} className="sb-savedview">
    <button type="button" className="menu__item sb-savedview__apply" role="menuitem" title={view.name} onClick={() => act(() => apply(view.id))}>
     <span className="menu__t od-truncate" dir="auto">{view.name}</span>
    </button>
    <button type="button" className="menu__item sb-savedview__act" role="menuitem" aria-label={t('sbViewSavedRenameNamed', view.name)} title={t('sbViewSavedRenameNamed', view.name)} onClick={() => act(() => rename(view))}>
     <ShellIcon name="pencil"/>
    </button>
    <button type="button" className="menu__item sb-savedview__act" role="menuitem" aria-label={t('sbViewSavedUpdateNamed', view.name)} title={t('sbViewSavedUpdateNamed', view.name)} onClick={() => act(() => update(view))}>
     <ShellIcon name="repeat"/>
    </button>
    <button type="button" className="menu__item sb-savedview__act sb-savedview__del" role="menuitem" aria-label={t('sbViewSavedDeleteNamed', view.name)} title={t('sbViewSavedDeleteNamed', view.name)} onClick={() => act(() => remove(view))}>
     <ShellIcon name="trash"/>
    </button>
   </div>)}
  </div>}
  <button type="button" className="menu__item sb-savedview__save" role="menuitem" aria-disabled={full || undefined} title={full ? t('sbViewSavedMost') : undefined}
   onClick={() => { if (!full) act(save); }}>
   <ShellIcon name="pin"/><span className="menu__t">{t('sbViewSave')}</span>{full && <span className="menu__d">{t('sbViewSavedMost')}</span>}
  </button>
 </div>;
}

// The name of a saved view, for Save view… and Rename view…: Enter saves, Escape and Cancel close it.
export function SavedViewDialog({ title, say, submit, initial = '', done }: {
 title: string;
 say: string;
 submit: string;
 initial?: string;
 done: (name: string | null) => void;
}) {
 const { t } = useI18n();
 const id = useId();
 const box = useRef<HTMLDialogElement>(null);
 const input = useRef<HTMLInputElement>(null);
 const ended = useRef(false);
 const [name, setName] = useState(initial);
 useLayoutEffect(() => {
  const dialog = box.current;
  if (dialog && !dialog.open) dialog.showModal();
  input.current?.focus(); input.current?.select();
 }, []);
 const clean = name.replace(/\s+/g, ' ').trim();
 // The dialog's own close event can follow the button's call; one answer only.
 const end = (value: string | null) => { if (ended.current) return; ended.current = true; done(value); };
 const close = (value: string | null) => { ended.current = true; box.current?.close(); done(value); };
 const submitNow = () => { if (!clean) return; close(clean); };
 return <dialog ref={box} className="gw modal modal--sm cf-dlg sv-dlg" aria-labelledby={`${id}-title`} aria-describedby={`${id}-say`} onClose={() => end(null)}>
  <div className="modal__inner">
   <header className="modal__head">
    <div className="modal__titles"><h2 className="modal__title" id={`${id}-title`}>{title}</h2><p className="modal__sub" id={`${id}-say`}>{say}</p></div>
    <button type="button" className="ibtn" aria-label={t('close')} onClick={() => close(null)}><ShellIcon name="x"/></button>
   </header>
   <div className="modal__body sv-body">
    <label className="set-label" htmlFor={`${id}-name`}>{t('sbViewSaveName')}</label>
    <input ref={input} id={`${id}-name`} className="set-input" type="text" maxLength={60} dir="auto" value={name}
     onChange={event => setName(event.target.value)}
     onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); submitNow(); } }}/>
   </div>
   <footer className="modal__foot modal__foot--end">
    <button type="button" className="btn btn--secondary" onClick={() => close(null)}>{t('cancel')}</button>
    <button type="button" className="btn btn--primary" disabled={!clean} onClick={submitNow}>{submit}</button>
   </footer>
  </div>
 </dialog>;
}
