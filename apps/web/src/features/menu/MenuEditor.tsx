import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import type { MenuDesk } from '../../../../../packages/contracts/src/menu-order.js';
import type { Language } from '../../../../../packages/contracts/src/index.js';
import type {
  MenuItem,
  MenuOffer,
  MenuBrand,
  MerchantMenu,
  MerchantMenuState,
} from '../../../../../packages/contracts/src/merchant-menu.js';
import { api, ApiError, errorText } from '../../api.js';
import { portalAssetUrl } from '../../portals.js';
import { ColorField } from '../BrandControls.js';
import {
  formatPrice,
  menuChanges,
  menuProblems,
  menuText,
  nameFromFile,
  parsePrice,
  priceInput,
  offerState,
  menuToEdit,
  menuToSave,
  sameMenu,
  unfinishedItems,
  type MenuField,
} from '../merchant-menu-format.js';
import { FontPicker } from './FontPicker.js';
import { ItemSheet, type Cutout, type SheetState, type Upload } from './ItemSheet.js';
import { menuLook } from './menu-theme.js';
import { MenuView } from './MenuView.js';
import { TableCodes } from './TableCodes.js';
import {
  autoCrop,
  cutOut,
  ownerImage,
  PhotoPick,
  problemText,
  uploadPhoto,
  type PickedPhoto,
} from './PhotoPick.js';
import { sampleImages, sampleKinds, withSampleItems, type SampleKind } from './menu-sample.js';
import { LookSettings } from './LookSettings.js';
import './menu-editor.css';
import { HoldButton } from '../../controls/HoldButton.js';
import { arCount } from '../../locale.js';

type Copy = MerchantMenu['title'];
type Category = MerchantMenu['categories'][number];
type Tab = 'items' | 'offers' | 'look' | 'share';
/** Typed price text, only for boxes that don't simply show the saved price. */
type Prices = Record<string, string>;
/** Unsaved edits kept on this device, so leaving the tab (or a failed save) loses nothing. */
type Backup = { revision: number; menu: MerchantMenu; prices: Prices };
type Removed =
  | { kind: 'item'; categoryId: string; index: number; item: MenuItem; name: string }
  | { kind: 'category'; index: number; category: Category; name: string }
  | { kind: 'offer'; index: number; offer: MenuOffer; name: string };
type Autosave = 'idle' | 'saving' | 'saved' | 'failed';

const blank = (): Copy => ({ ar: '', en: '' });
/** A new menu carries the shop's name; the owner can change it. */
const newMenu = (brand?: MenuBrand): MerchantMenu => ({
  title: { ar: (brand?.name ?? '').slice(0, 100), en: '' },
  description: blank(),
  layout: 'sidebar',
  hero: 'centered',
  categories: [],
});
const ownerPreviewPath = /^\/platform\/merchants\/[^/]+\/owner-view\/?$/;
const moveTo = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [entry] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, entry!);
  return next;
};
const withItem = (menu: MerchantMenu, id: string, change: (item: MenuItem) => MenuItem) => ({
  ...menu,
  categories: menu.categories.map((category) =>
    category.items.some((item) => item.id === id)
      ? { ...category, items: category.items.map((item) => (item.id === id ? change(item) : item)) }
      : category,
  ),
});

function readBackup(key: string): Backup | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Backup> | null;
    if (
      value &&
      typeof value.revision === 'number' &&
      Array.isArray(value.menu?.categories) &&
      value.prices &&
      typeof value.prices === 'object'
    )
      return value as Backup;
  } catch {
    // A broken backup is no backup.
  }
  return undefined;
}
function writeBackup(key: string, backup: Backup | undefined) {
  try {
    if (backup) localStorage.setItem(key, JSON.stringify(backup));
    else localStorage.removeItem(key);
  } catch {
    // Private mode or a full disk: the server autosave still runs.
  }
}

/** Under an item: what became of its photo's background, and the way back to the original. */
function CutoutNote({
  cutout,
  on,
  ar,
  turn,
}: {
  cutout: Cutout;
  on: boolean;
  ar: boolean;
  turn: (on: boolean) => void;
}) {
  const [text, action] =
    cutout.state === 'busy'
      ? [ar ? 'بنشيل الخلفية…' : 'Removing the background…', '']
      : cutout.state === 'none'
        ? [
            ar ? 'الخلفية ماتشالتش: المنتج مش واضح لوحده.' : 'Background kept: no clear product.',
            '',
          ]
        : cutout.state === 'failed'
          ? [
              ar ? 'الخلفية ماتشالتش.' : 'The background wasn’t removed.',
              ar ? 'جرّب تاني' : 'Try again',
            ]
          : on
            ? [ar ? 'من غير خلفية.' : 'No background.', ar ? 'رجّع الأصل' : 'Use the original']
            : [
                ar ? 'الصورة الأصلية.' : 'Original photo.',
                ar ? 'شيل الخلفية' : 'Remove background',
              ];
  return (
    <small className="me-cut" role="status">
      {text}{' '}
      {action && (
        <button type="button" className="text-button" onClick={() => turn(!on)}>
          {action}
        </button>
      )}
    </small>
  );
}

/** The editor inside the new-shop wizard: the shop doesn't exist yet, so there is nothing to publish. */
export type DraftMenu = {
  id: string;
  /** The wizard's own buttons, in place of Publish. */
  footer: ReactNode;
  /** Set by the editor: saves everything, photos included. False when something needs the admin. */
  finish: { current: (() => Promise<boolean>) | null };
};

export function MenuEditor({
  merchantId = '',
  draft,
  lang,
  onOpenBrand,
  onOpenPlan,
}: {
  merchantId?: string;
  draft?: DraftMenu;
  lang: Language;
  /** Opens the shop identity (logo, colors, font) in the dashboard. */
  onOpenBrand?: () => void;
  /** Opens the shop's plan, where ordering is added. */
  onOpenPlan?: () => void;
}) {
  const ar = lang === 'ar';
  const other: Language = ar ? 'en' : 'ar';
  const readOnly = ownerPreviewPath.test(location.pathname);
  const base = draft ? '/platform/provisioning-drafts/' + draft.id : '/merchants/' + merchantId;
  const backupKey = 'perks.menu-draft.' + (draft?.id ?? merchantId);
  // Edits older than the saved menu wait here for the owner's choice while new edits keep saving.
  const olderKey = backupKey + '.older';
  const root = useRef<HTMLElement>(null);
  const previewDialog = useRef<HTMLDialogElement>(null);
  const [menu, setMenu] = useState(() => newMenu());
  const [prices, setPrices] = useState<Prices>({});
  const [state, setState] = useState<MerchantMenuState>();
  const [tab, setTab] = useState<Tab>(draft ? 'look' : 'items');
  const [preview, setPreview] = useState<Language>(lang);
  const [previewBranch, setPreviewBranch] = useState<string>();
  // The preview may show sample pictures of each kind, and a smaller or larger phone.
  const [sample, setSample] = useState<SampleKind | 'mine'>('mine');
  const [screen, setScreen] = useState<'small' | 'medium' | 'large'>('medium');
  useEffect(() => setPreview(lang), [lang]);
  // What the team marked sold out during the shift, kept beside the menu itself.
  const [soldOut, setSoldOut] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (draft || !merchantId) return;
    let active = true;
    void api<MenuDesk>('/merchants/' + merchantId + '/menu-desk')
      .then(
        (desk) =>
          active && setSoldOut(new Set(desk.items.filter((i) => i.soldOut).map((i) => i.id))),
      )
      .catch(() => {
        /* A marker only: the editor works without it. */
      });
    return () => {
      active = false;
    };
  }, [merchantId, draft]);
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, retry] = useState(0);
  const [autosave, setAutosave] = useState<Autosave>('idle');
  const [failedEdit, setFailedEdit] = useState<{ menu: MerchantMenu; prices: Prices }>();
  const [saveError, setSaveError] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [focusField, setFocusField] = useState<MenuField>();
  const [removed, setRemoved] = useState<Removed>();
  const [confirming, setConfirming] = useState<string>();
  const [confirmUnpublish, setConfirmUnpublish] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [restored, setRestored] = useState(false);
  const [olderBackup, setOlderBackup] = useState<Backup>();
  const [sheet, setSheet] = useState<SheetState>();
  const [uploads, setUploads] = useState<
    Record<string, Upload & { kind: 'item' | 'offer' | 'hero' }>
  >({});
  const [photoNote, setPhotoNote] = useState('');
  const [otherNames, setOtherNames] = useState<Record<string, boolean>>({});
  const [copied, setCopied] = useState(false);
  // A shop with several branches prints one menu QR per branch, so each order reaches its branch.
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (draft || !merchantId) return;
    let active = true;
    void api<{ branches: { id: string; name: string; status: string }[] }>(
      '/merchants/' + merchantId + '/branches',
    )
      .then((r) => {
        if (active) setBranches(r.branches.filter((b) => b.status === 'active'));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [merchantId, draft]);
  // Phones reorder one category at a time: its rows swap price and switch for ↑ ↓.
  const [reordering, setReordering] = useState<string>();
  const dragging = useRef<{ kind: 'item' | 'category'; id: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<string>();
  const path = base + '/menu';
  const imageUrl = (id: string) => sampleImages[id] ?? ownerImage(base, id);

  useEffect(() => {
    let active = true;
    void api<MerchantMenuState>(path, { timeoutMs: 12000 })
      .then((result) => {
        if (!active) return;
        const saved = result.menu ?? newMenu(result.brand);
        const backup = readOnly ? undefined : readBackup(backupKey);
        setState(result);
        setShowErrors(false);
        if (backup && backup.revision === result.revision) {
          // Nothing was saved since these edits: they simply continue.
          setMenu(backup.menu);
          setPrices(backup.prices);
          setRestored(!sameMenu(menuToSave(backup.menu, backup.prices), saved));
        } else {
          const opened = menuToEdit(saved);
          setMenu(opened.menu);
          setPrices(opened.prices);
          if (backup && !sameMenu(menuToSave(backup.menu, backup.prices), saved))
            writeBackup(olderKey, backup);
          if (backup) writeBackup(backupKey, undefined);
        }
        const older = readOnly ? undefined : readBackup(olderKey);
        if (older && !sameMenu(menuToSave(older.menu, older.prices), saved)) setOlderBackup(older);
        else if (older) writeBackup(olderKey, undefined);
      })
      .catch((error: unknown) => {
        if (active) setProblem(errorText(error, lang));
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);

  const saved = state?.menu ?? newMenu(state?.brand);
  const problems = menuProblems(menu, prices, lang);
  const errorFor = (field: MenuField, itemId?: string) => {
    const found = problems.find((entry) => entry.field === field);
    if (!found) return undefined;
    // A half-typed price is flagged at once; empty boxes only once the owner tries to publish.
    if (showErrors || (itemId && (prices[itemId] ?? '').trim())) return found.message;
    return undefined;
  };
  const unfinished = unfinishedItems(menu, prices, problems);
  // A price typed so it cannot be read is an edit the saved menu does not have.
  const unreadable = problems.some(
    (entry) =>
      entry.field.endsWith('-price') &&
      prices[entry.field.replace(/^(item|offer)-|-price$/g, '')]?.trim(),
  );
  const toSave = menuToSave(menu, prices);
  const dirty = !!state && (!sameMenu(toSave, saved) || unreadable);
  const incomplete = problems.length > 0;
  // A shop's own menu is saved while items still miss a name or a price; only publishing waits.
  const blocked = incomplete && (!!draft || !unfinished.only);
  // "Published" speaks about the version customers have: the first new edit makes it old news.
  useEffect(() => {
    if (dirty) setStatus('');
  }, [dirty]);
  const uploading = Object.values(uploads).some((upload) => upload.status === 'uploading');

  useEffect(() => {
    if (!(dirty || uploading) || readOnly) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty, uploading, readOnly]);

  // Keep a copy on this device on every change, and drop it once the server has everything.
  useEffect(() => {
    if (!state || readOnly) return;
    writeBackup(backupKey, dirty ? { revision: state.revision, menu, prices } : undefined);
  }, [state, menu, prices, dirty, readOnly]);

  // Save the draft by itself a moment after the owner stops typing.
  const failedThisEdit = failedEdit?.menu === menu && failedEdit.prices === prices;
  useEffect(() => {
    if (!state || readOnly || !dirty || blocked || busy || conflict) return;
    if (autosave === 'saving' || failedThisEdit) return;
    const timer = setTimeout(() => void saveDraft(), 1200);
    return () => clearTimeout(timer);
  });

  useEffect(() => {
    if (!focusField) return;
    const input = root.current?.querySelector<HTMLElement>(`[data-field="${focusField}"]`);
    input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    input?.focus({ preventScroll: true });
    setFocusField(undefined);
  }, [focusField]);

  useEffect(() => {
    if (!removed) return;
    const timer = setTimeout(() => setRemoved(undefined), 15000);
    return () => clearTimeout(timer);
  }, [removed]);

  function conflictFound() {
    setConflict(true);
    setProblem(
      ar
        ? 'فيه نسخة أحدث من المنيو اتحفظت من مكان تاني. تعديلاتك هنا محفوظة على الجهاز ده بس لحد ما تحمّل أحدث نسخة.'
        : 'A newer version of this menu was saved elsewhere. Your edits here are kept on this device until you load the latest version.',
    );
  }

  // What the last render held, for work that outlives it (finishing the wizard step).
  const now = useRef({ menu, prices, toSave, saved, problems, uploads, state });
  now.current = { menu, prices, toSave, saved, problems, uploads, state };
  const saving = useRef<Promise<boolean>>(undefined);
  const photoWork = useRef(new Set<Promise<void>>());
  const track = (work: Promise<void>) => {
    photoWork.current.add(work);
    void work.finally(() => photoWork.current.delete(work));
  };
  const rendered = () => new Promise((done) => setTimeout(done, 60));
  const warnedPhoto = useRef(false);
  if (draft)
    draft.finish.current = async () => {
      // Not loaded: nothing was changed here, so nothing can be lost.
      if (!now.current.state) return true;
      while (photoWork.current.size) {
        await Promise.allSettled([...photoWork.current]);
        await rendered();
      }
      if (
        !warnedPhoto.current &&
        Object.values(now.current.uploads).some((upload) => upload.status === 'failed')
      ) {
        warnedPhoto.current = true;
        setProblem(
          ar
            ? 'فيه صورة ماترفعتش. جرّبها تاني، أو كمّل من غيرها.'
            : 'A photo didn’t upload. Try it again, or continue without it.',
        );
        return false;
      }
      await saving.current;
      await rendered();
      if (now.current.problems.length) {
        setShowErrors(true);
        reveal(now.current.problems[0]!.field);
        return false;
      }
      return sameMenu(now.current.toSave, now.current.saved) || saveDraft();
    };

  const saveDraft = () => (saving.current = sendDraft());
  async function sendDraft() {
    const { state, menu, prices, toSave } = now.current;
    if (!state) return false;
    const sent = { menu, prices };
    setAutosave('saving');
    setSaveError('');
    try {
      const result = await api<MerchantMenuState>(path, {
        method: 'PUT',
        revision: state.revision,
        timeoutMs: 12000,
        body: { action: 'save', menu: toSave },
        quiet: true,
      });
      // The editor keeps what the owner is typing; only the saved copy moves forward.
      setState(result);
      setAutosave('saved');
      setFailedEdit(undefined);
      setRestored(false);
      return true;
    } catch (error) {
      setAutosave('failed');
      setFailedEdit(sent);
      if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') conflictFound();
      else setSaveError(errorText(error, lang));
      return false;
    }
  }

  /** Shows a field wherever it lives: its tab, or the item's sheet for an item's sizes. */
  function reveal(field: MenuField) {
    if (field === 'title') setTab('look');
    else if (field.startsWith('offer-')) setTab('offers');
    else {
      setTab('items');
      const match = /^item-(.+)-options$/.exec(field);
      if (match) setSheet({ mode: 'edit', itemId: match[1]! });
    }
    setFocusField(field);
  }
  /** A value the server refused inside an item's closed sheet: open that item. */
  function openRefused(error: unknown) {
    if (!(error instanceof ApiError)) return;
    const [, category, item, part] =
      /^menu\.categories\.(\d+)\.items\.(\d+)(?:\.(\w+))?/.exec(error.unplaced[0]?.path ?? '') ??
      [];
    const found = menu.categories[Number(category)]?.items[Number(item)];
    if (!found) return;
    // The name and the price are in the list; everything else is only in the sheet.
    if (part === 'name' || part === 'price') reveal(`item-${found.id}-${part}`);
    else {
      setTab('items');
      setSheet({ mode: 'edit', itemId: found.id });
    }
  }
  function showProblems() {
    setShowErrors(true);
    if (problems[0]) reveal(problems[0].field);
  }

  async function act(action: 'publish' | 'unpublish') {
    if (!state || busy) return;
    setProblem('');
    setStatus('');
    if (action === 'publish' && incomplete) {
      showProblems();
      return;
    }
    setBusy(true);
    try {
      const result = await api<MerchantMenuState>(path, {
        method: 'PUT',
        revision: state.revision,
        timeoutMs: 12000,
        body: action === 'unpublish' ? { action } : { action, menu },
      });
      setState(result);
      setConfirmUnpublish(false);
      setReviewing(false);
      setStatus(
        action === 'publish'
          ? ar
            ? 'اتنشر. الزباين بيشوفوا النسخة دي على نفس الرابط ونفس الـQR.'
            : 'Published. Customers now see this version at the same link and QR.'
          : ar
            ? 'اتلغى النشر. الرابط مقفول، والمسودة محفوظة عندك.'
            : 'Unpublished. The link is closed and your draft is kept.',
      );
    } catch (error) {
      setReviewing(false);
      if (error instanceof ApiError && error.code === 'REVISION_CONFLICT') conflictFound();
      else {
        openRefused(error);
        setProblem(errorText(error, lang));
      }
    } finally {
      setBusy(false);
    }
  }

  // ---- Products without their background: made once per photo, switched on and off freely ----
  const [cutouts, setCutouts] = useState<Record<string, Cutout>>({});
  const declined = useRef(new Set<string>());
  // One photo at a time: the server turns away the ones that would wait too long, so twenty sent
  // together came back with some of their backgrounds still on.
  const cutLine = useRef<Promise<unknown>>(Promise.resolve());
  async function removeBackground(itemId: string, image: string) {
    setCutouts((all) => ({ ...all, [image]: { state: 'busy' } }));
    try {
      const turn = cutLine.current.then(() => cutOut(base, image));
      cutLine.current = turn.catch(() => {});
      const id = await turn;
      const off = declined.current.has(image);
      setCutouts((all) => ({
        ...all,
        [image]: id ? { state: 'done', id, off } : { state: 'none' },
      }));
      if (id && !off)
        setMenu((current) =>
          withItem(current, itemId, (item) =>
            item.image === image ? { ...item, cutout: id } : item,
          ),
        );
    } catch {
      setCutouts((all) => ({ ...all, [image]: { state: 'failed' } }));
    }
  }
  const setCutout = (itemId: string, image: string, on: boolean) => {
    if (on) declined.current.delete(image);
    else declined.current.add(image);
    const known = cutouts[image];
    if (known?.id) setCutouts({ ...cutouts, [image]: { ...known, off: !on } });
    else if (on) track(removeBackground(itemId, image));
  };

  // ---- Photos: uploaded in the background, each with its own retry ----
  const onUploaded = useRef(new Map<string, (asset: string) => void>());
  async function runUpload(id: string, base64: string) {
    setUploads((all) => ({ ...all, [id]: { ...all[id]!, status: 'uploading', error: '' } }));
    try {
      const asset = await uploadPhoto(base, base64);
      setUploads((all) => ({ ...all, [id]: { ...all[id]!, status: 'done', assetId: asset } }));
      onUploaded.current.get(id)?.(asset);
    } catch (error) {
      setUploads((all) => ({
        ...all,
        [id]: { ...all[id]!, status: 'failed', error: errorText(error, lang) },
      }));
    }
  }
  function startUpload(id: string, photo: PickedPhoto, kind: 'item' | 'offer' | 'hero' = 'item') {
    // A new picture for the first page replaces any still uploading.
    if (kind === 'hero')
      setUploads((all) =>
        Object.fromEntries(Object.entries(all).filter(([, upload]) => upload.kind !== 'hero')),
      );
    onUploaded.current.set(
      id,
      kind === 'hero'
        ? (asset) =>
            setMenu((current) => ({ ...current, look: { ...current.look, heroImage: asset } }))
        : kind === 'item'
          ? (asset) => {
              setMenu((current) =>
                withItem(current, id, (item) => ({ ...item, image: asset, cutout: null })),
              );
              track(removeBackground(id, asset));
            }
          : (asset) =>
              setMenu((current) => ({
                ...current,
                offers: [
                  ...(current.offers ?? []),
                  { id, image: asset, title: blank(), subtitle: blank(), price: null },
                ],
              })),
    );
    setUploads((all) => ({ ...all, [id]: { ...photo, kind, status: 'uploading' } }));
    track(runUpload(id, photo.base64));
  }
  const retryUpload = (id: string) => {
    const upload = uploads[id];
    if (upload) track(runUpload(id, upload.base64));
  };

  if (!state)
    return (
      <section className="panel">
        {problem ? (
          <div className="notice error" role="alert">
            <p>{problem}</p>
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setProblem('');
                retry(attempt + 1);
              }}
            >
              {ar ? 'حاول تاني' : 'Try again'}
            </button>
          </div>
        ) : (
          <p role="status">{ar ? 'المنيو بيتحمّل…' : 'Loading menu…'}</p>
        )}
      </section>
    );

  const brand = state.brand;
  const look = menuLook(menu, brand);
  const logoUrl = !brand.logoAssetId
    ? null
    : draft
      ? portalAssetUrl('/api/v1' + base + '/logo/' + brand.logoAssetId)
      : imageUrl(brand.logoAssetId);
  const offers = menu.offers ?? [];
  const pendingOffers = Object.entries(uploads).filter(
    ([, upload]) => upload.kind === 'offer' && upload.status !== 'done',
  );
  const itemCount = menu.categories.reduce((total, entry) => total + entry.items.length, 0);
  const hasItems = itemCount > 0;
  const framedItems = menu.categories
    .flatMap((category) => category.items)
    .filter((item) => item.image && !item.cutout && cutouts[item.image]?.state !== 'none');
  const cutting = Object.values(cutouts).some((entry) => entry.state === 'busy');
  const changes = menuChanges(menu, state.live, lang);
  const qrPath = state.publicUrl
    ? '/api/v1/public/menus/' + state.publicUrl.split('/').pop() + '/qr'
    : '';

  const updateCategory = (updated: Category) =>
    setMenu({
      ...menu,
      categories: menu.categories.map((category) =>
        category.id === updated.id ? updated : category,
      ),
    });
  const changeItem = (item: MenuItem) => setMenu(withItem(menu, item.id, () => item));
  const typePrice = (item: MenuItem, text: string) => {
    setPrices({ ...prices, [item.id]: text });
    const cents = parsePrice(text);
    if (cents !== undefined && cents !== item.price) changeItem({ ...item, price: cents });
  };
  // Once a price reads well, show it the way it was saved: "٤٥" becomes "45".
  const tidyPrice = (item: { id: string; price?: number | null }) => {
    const typed = prices[item.id];
    if (
      typed !== undefined &&
      (parsePrice(typed) === item.price || (!typed.trim() && item.price == null))
    ) {
      const rest = { ...prices };
      delete rest[item.id];
      setPrices(rest);
    }
  };
  const moveItem = (itemId: string, toCategory: string, toIndex?: number) => {
    const from = menu.categories.find((category) =>
      category.items.some((item) => item.id === itemId),
    );
    const item = from?.items.find((entry) => entry.id === itemId);
    if (!from || !item) return;
    const target = menu.categories.find((category) => category.id === toCategory);
    if (!target || (target.id !== from.id && target.items.length >= 40)) return;
    setMenu({
      ...menu,
      categories: menu.categories.map((category) => {
        if (category.id === from.id && category.id === toCategory)
          return {
            ...category,
            items: moveTo(
              category.items,
              category.items.indexOf(item),
              toIndex ?? category.items.length,
            ),
          };
        if (category.id === from.id)
          return { ...category, items: category.items.filter((entry) => entry.id !== itemId) };
        if (category.id === toCategory) {
          const items = [...category.items];
          items.splice(toIndex ?? items.length, 0, item);
          return { ...category, items };
        }
        return category;
      }),
    });
  };
  const removeItem = (itemId: string) => {
    const category = menu.categories.find((entry) =>
      entry.items.some((item) => item.id === itemId),
    );
    if (!category) return;
    const index = category.items.findIndex((item) => item.id === itemId);
    const item = category.items[index]!;
    updateCategory({ ...category, items: category.items.filter((entry) => entry.id !== itemId) });
    setRemoved({
      kind: 'item',
      categoryId: category.id,
      index,
      item,
      name: menuText(item.name, lang) || (ar ? 'الصنف' : 'the item'),
    });
  };
  const removeCategory = (category: Category, index: number) => {
    setConfirming(undefined);
    setMenu({ ...menu, categories: menu.categories.filter((entry) => entry.id !== category.id) });
    setRemoved({
      kind: 'category',
      index,
      category,
      name: menuText(category.name, lang) || (ar ? 'القسم' : 'the category'),
    });
  };
  const undo = () => {
    if (!removed) return;
    if (removed.kind === 'category') {
      const categories = [...menu.categories];
      categories.splice(Math.min(removed.index, categories.length), 0, removed.category);
      setMenu({ ...menu, categories });
    } else if (removed.kind === 'offer') {
      const list = [...offers];
      list.splice(Math.min(removed.index, list.length), 0, removed.offer);
      setMenu({ ...menu, offers: list });
    } else {
      const category = menu.categories.find((entry) => entry.id === removed.categoryId);
      if (category) {
        const items = [...category.items];
        items.splice(Math.min(removed.index, items.length), 0, removed.item);
        updateCategory({ ...category, items });
      }
    }
    setRemoved(undefined);
  };
  const undoCategory =
    removed?.kind === 'item'
      ? menu.categories.find((entry) => entry.id === removed.categoryId)
      : undefined;
  const canUndo = removed
    ? removed.kind === 'category'
      ? menu.categories.length < 20 && itemCount + removed.category.items.length <= 240
      : removed.kind === 'offer'
        ? offers.length < 5
        : !!undoCategory && undoCategory.items.length < 40 && itemCount < 240
    : false;
  const newCategory = () => {
    const id = crypto.randomUUID();
    setMenu({ ...menu, categories: [...menu.categories, { id, name: blank(), items: [] }] });
    setFocusField(`category-${id}-name`);
  };
  const openNewItem = (categoryId: string) =>
    setSheet({ mode: 'new', categoryId, itemId: crypto.randomUUID() });
  /** Many photos at once: each becomes an item waiting for its name and price. */
  async function addPhotos(category: Category, files: File[]) {
    setPhotoNote('');
    const room = Math.min(40 - category.items.length, 240 - itemCount);
    const accepted: { id: string; name: string; photo: PickedPhoto }[] = [];
    const failures: string[] = [];
    for (const file of files.slice(0, room)) {
      try {
        accepted.push({
          id: crypto.randomUUID(),
          name: nameFromFile(file.name),
          photo: await autoCrop(file, 1),
        });
      } catch (error) {
        failures.push(`${file.name}: ${problemText(error, ar)}`);
      }
    }
    if (files.length > room)
      failures.push(
        ar
          ? `القسم مايشيلش أكتر من 40 صنف؛ اتضاف ${room} بس.`
          : `A category holds 40 items; only ${room} were added.`,
      );
    if (accepted.length) {
      setMenu((current) => ({
        ...current,
        categories: current.categories.map((entry) =>
          entry.id === category.id
            ? {
                ...entry,
                items: [
                  ...entry.items,
                  ...accepted.map(({ id, name }) => ({
                    id,
                    name: { ...blank(), [lang]: name },
                    description: blank(),
                    price: 0,
                    available: true,
                    image: null,
                  })),
                ],
              }
            : entry,
        ),
      }));
      setPrices((current) => ({
        ...current,
        ...Object.fromEntries(accepted.map(({ id }) => [id, ''])),
      }));
      for (const { id, photo } of accepted) startUpload(id, photo);
    }
    // Names read from the files' own names are a start; the owner still looks at them.
    const named = accepted.some(({ name }) => name);
    setPhotoNote(
      (accepted.length
        ? ar
          ? `اتضاف ${arCount(accepted.length, 'item')} بالصور. ` +
            (named ? 'راجع الأسماء واكتب الأسعار.' : 'اكتب لكل واحد اسمه وسعره.')
          : `Added ${accepted.length} item${accepted.length === 1 ? '' : 's'} from photos. ` +
            (named ? 'Check the names and add the prices.' : 'Give each a name and a price.')
        : '') + (failures.length ? ' ' + failures.join(' ') : ''),
    );
  }

  // ---- Drag to reorder (desktop); the arrow buttons do the same on phones ----
  const dragProps = (kind: 'item' | 'category', id: string) => ({
    draggable: !readOnly,
    onDragStart: (event: DragEvent) => {
      dragging.current = { kind, id };
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    },
    onDragEnd: () => {
      dragging.current = null;
      setDropTarget(undefined);
    },
  });
  const dropOnItem = (category: Category, index: number, targetId: string) => ({
    onDragOver: (event: DragEvent) => {
      if (dragging.current?.kind !== 'item') return;
      event.preventDefault();
      setDropTarget(targetId);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const drag = dragging.current;
      if (drag?.kind === 'item' && drag.id !== targetId) moveItem(drag.id, category.id, index);
      dragging.current = null;
      setDropTarget(undefined);
    },
  });
  const dropOnCategory = (index: number, category: Category) => ({
    onDragOver: (event: DragEvent) => {
      if (!dragging.current) return;
      event.preventDefault();
      setDropTarget(category.id);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      const drag = dragging.current;
      if (drag?.kind === 'category' && drag.id !== category.id) {
        const from = menu.categories.findIndex((entry) => entry.id === drag.id);
        setMenu({ ...menu, categories: moveTo(menu.categories, from, index) });
      } else if (drag?.kind === 'item') moveItem(drag.id, category.id);
      dragging.current = null;
      setDropTarget(undefined);
    },
  });

  const missing =
    unfinished.names && unfinished.prices
      ? ['اسم وسعر', 'a name and a price']
      : unfinished.names
        ? ['اسم', 'a name']
        : ['سعر', 'a price'];
  const unfinishedText = ar
    ? unfinished.count === 1
      ? `فاضل صنف واحد محتاج ${missing[0]}.`
      : `فاضل ${arCount(unfinished.count, 'item')} محتاجين ${missing[0]}.`
    : `${unfinished.count} item${unfinished.count === 1 ? ' still needs' : 's still need'} ${missing[1]}.`;
  const saveLine = readOnly ? null : autosave === 'saving' ? (
    <span className="me-save-state">{ar ? 'بيتحفظ…' : 'Saving…'}</span>
  ) : dirty && blocked ? (
    <span className="me-save-state blocked">
      {ar
        ? `ماتحفظش لسه: ${problems.length === 1 ? 'حاجة ناقصة' : problems.length + ' حاجات ناقصة'}.`
        : `Not saved yet: ${problems.length === 1 ? '1 thing needs' : problems.length + ' things need'} fixing.`}{' '}
      <button type="button" className="text-button" onClick={showProblems}>
        {ar ? 'وريني' : 'Show me'}
      </button>
    </span>
  ) : autosave === 'failed' && failedThisEdit && !conflict ? (
    <span className="me-save-state blocked" role="alert">
      {(ar
        ? 'ماتحفظش على السيرفر، بس محفوظ على الجهاز ده. '
        : 'Not saved to the server, but kept on this device. ') + saveError}{' '}
      <button
        type="button"
        className="text-button"
        onClick={() => {
          setFailedEdit(undefined);
          void saveDraft();
        }}
      >
        {ar ? 'جرّب تاني' : 'Try again'}
      </button>
    </span>
  ) : unfinished.only && unfinished.count > 0 ? (
    <span className="me-save-state">
      {!dirty && (ar ? 'اتحفظ. ' : 'Saved. ')}
      {unfinishedText}{' '}
      <button type="button" className="text-button" onClick={showProblems}>
        {ar ? 'كمّلهم' : 'Finish them'}
      </button>
    </span>
  ) : dirty ? (
    <span className="me-save-state">{ar ? 'هيتحفظ لوحده…' : 'Saving shortly…'}</span>
  ) : state.menu ? (
    draft || (state.published && !changes.length) ? (
      <span className="me-save-state done">{ar ? 'اتحفظ ✓' : 'Saved ✓'}</span>
    ) : (
      <span className="me-save-state">
        {state.published
          ? ar
            ? `عندك ${arCount(changes.length, 'edit')} لسه ما اتنشرتش.`
            : `You have ${changes.length} saved edit${changes.length === 1 ? '' : 's'} not published yet.`
          : ar
            ? 'محفوظ، ولسه ما اتنشرش.'
            : 'Saved, not published yet.'}
      </span>
    )
  ) : null;

  const tabs: [Tab, string][] = [
    ['items', ar ? 'الأصناف' : 'Items'],
    ['offers', ar ? 'العروض' : 'Offers'],
    ['look', ar ? 'الشكل' : 'Look'],
    ...(draft ? [] : [['share', ar ? 'المشاركة' : 'Share'] as [Tab, string]]),
  ];

  const nameInput = (
    value: Copy,
    update: (value: Copy) => void,
    field: MenuField | undefined,
    label: string,
    key: string,
  ) => (
    <div className="me-names">
      <input
        className="me-inline-input"
        aria-label={label}
        data-field={field}
        lang={lang}
        dir={ar ? 'rtl' : 'ltr'}
        maxLength={100}
        placeholder={label}
        value={value[lang]}
        aria-invalid={field && errorFor(field) ? true : undefined}
        onChange={(event) => update({ ...value, [lang]: event.target.value })}
      />
      {otherNames[key] || value[other] ? (
        <input
          className="me-inline-input me-other"
          aria-label={label + (ar ? ' بالإنجليزي' : ' in Arabic')}
          lang={other}
          dir={other === 'ar' ? 'rtl' : 'ltr'}
          maxLength={100}
          placeholder={ar ? 'بالإنجليزي (اختياري)' : 'In Arabic (optional)'}
          value={value[other]}
          onChange={(event) => update({ ...value, [other]: event.target.value })}
        />
      ) : (
        <button
          type="button"
          className="me-chip"
          onClick={() => setOtherNames({ ...otherNames, [key]: true })}
        >
          {ar ? 'EN' : 'ع'}
        </button>
      )}
      {field && errorFor(field) && <small className="me-error">{errorFor(field)}</small>}
    </div>
  );

  // How removing the backgrounds went, for the photos added in this visit.
  const cuts = Object.values(cutouts);
  const cutDone = cuts.filter((entry) => entry.state === 'done').length;
  const cutLeft = cuts.length - cutDone;
  const cutLineText =
    cuts.length < 2
      ? ''
      : cutting
        ? ar
          ? `بنشيل الخلفيات: ${cuts.filter((entry) => entry.state !== 'busy').length} من ${cuts.length}.`
          : `Removing backgrounds: ${cuts.filter((entry) => entry.state !== 'busy').length} of ${cuts.length}.`
        : ar
          ? `اتشالت خلفية ${cutDone} من الـ${cuts.length} صورة.` +
            (cutLeft ? ' الباقي هيبان بصورته كاملة.' : '')
          : `Background removed from ${cutDone} of ${cuts.length} photos.` +
            (cutLeft ? ' The rest show the whole photo.' : '');

  const itemsPanel = (
    <div className="me-items">
      {!menu.categories.length && (
        <div className="me-empty">
          <p>
            {ar
              ? 'ابدأ بقسم، زي «مشروبات سخنة»، وبعدين ضيف أصنافه بصورها.'
              : 'Start with a category, like “Hot drinks”, then add its items with photos.'}
          </p>
        </div>
      )}
      {photoNote && (
        <p className="notice" role="status">
          {photoNote}
        </p>
      )}
      {cutLineText && (
        <p className="me-cut-line" role="status">
          {cutLineText}
        </p>
      )}
      {menu.categories.map((category, index) => (
        <section
          key={category.id}
          className={
            'me-category' +
            (dropTarget === category.id ? ' drop' : '') +
            (reordering === category.id ? ' reordering' : '')
          }
          {...dropOnCategory(index, category)}
        >
          <header className="me-category-head">
            <span className="me-handle" aria-hidden="true" {...dragProps('category', category.id)}>
              ⠿
            </span>
            {nameInput(
              category.name,
              (name) => updateCategory({ ...category, name }),
              `category-${category.id}-name`,
              ar ? 'اسم القسم' : 'Category name',
              category.id,
            )}
            <span className="me-count">{category.items.length}</span>
            <button
              type="button"
              className="me-chip me-reorder-toggle"
              aria-pressed={reordering === category.id}
              onClick={() => setReordering(reordering === category.id ? undefined : category.id)}
            >
              {reordering === category.id ? (ar ? 'تمام' : 'Done') : ar ? 'رتّب' : 'Reorder'}
            </button>
            <span className="me-order">
              <button
                type="button"
                className="me-icon-button"
                aria-label={ar ? 'طلّع القسم فوق' : 'Move category up'}
                disabled={index === 0}
                onClick={() =>
                  setMenu({ ...menu, categories: moveTo(menu.categories, index, index - 1) })
                }
              >
                ↑
              </button>
              <button
                type="button"
                className="me-icon-button"
                aria-label={ar ? 'نزّل القسم تحت' : 'Move category down'}
                disabled={index === menu.categories.length - 1}
                onClick={() =>
                  setMenu({ ...menu, categories: moveTo(menu.categories, index, index + 1) })
                }
              >
                ↓
              </button>
            </span>
          </header>
          {category.items.length > 0 && (
            <ul className="me-rows">
              {category.items.map((item, itemIndex) => {
                const name = menuText(item.name, lang);
                const upload = uploads[item.id];
                const picture = item.cutout ?? item.image;
                const thumb = picture ? imageUrl(picture) : upload?.preview;
                const priceError = errorFor(`item-${item.id}-price`, item.id);
                const nameError = errorFor(`item-${item.id}-name`);
                return (
                  <li
                    key={item.id}
                    className={
                      'me-row' +
                      (dropTarget === item.id ? ' drop' : '') +
                      (item.available ? '' : ' off')
                    }
                    {...dropOnItem(category, itemIndex, item.id)}
                  >
                    <span className="me-handle" aria-hidden="true" {...dragProps('item', item.id)}>
                      ⠿
                    </span>
                    <button
                      type="button"
                      className="me-thumb"
                      aria-label={ar ? 'افتح تفاصيل الصنف' : 'Open item details'}
                      onClick={() => setSheet({ mode: 'edit', itemId: item.id })}
                    >
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          className={item.cutout ? 'cutout' : undefined}
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <span aria-hidden="true">{Array.from(name)[0] ?? '+'}</span>
                      )}
                      {upload?.status === 'uploading' && (
                        <span className="me-thumb-state" aria-label={ar ? 'بتترفع' : 'Uploading'} />
                      )}
                    </button>
                    <div className="me-row-name">
                      <input
                        className="me-row-input"
                        aria-label={ar ? 'اسم الصنف' : 'Item name'}
                        data-field={`item-${item.id}-name`}
                        lang={lang}
                        dir="auto"
                        maxLength={100}
                        placeholder={name || (ar ? 'اكتب اسم الصنف' : 'Type the item’s name')}
                        value={item.name[lang]}
                        aria-invalid={nameError ? true : undefined}
                        onChange={(event) =>
                          changeItem({
                            ...item,
                            name: { ...item.name, [lang]: event.target.value },
                          })
                        }
                      />
                      <button
                        type="button"
                        className="me-row-more"
                        onClick={() => setSheet({ mode: 'edit', itemId: item.id })}
                      >
                        <span dir="auto">
                          {menuText(item.description, lang) ||
                            (ar ? 'الوصف والأحجام والإضافات' : 'Description, sizes and extras')}
                        </span>
                      </button>
                      {nameError && <small className="me-error">{nameError}</small>}
                      {soldOut.has(item.id) && (
                        <small className="me-error">
                          {ar ? 'الفرع علّم عليه إنه خلص' : 'Marked sold out by the team'}
                        </small>
                      )}
                      {upload?.status === 'failed' && !item.image && (
                        <small className="me-error">
                          {ar ? 'الصورة ماترفعتش' : 'Photo not uploaded'}
                        </small>
                      )}
                      {item.image && cutouts[item.image] && (
                        <CutoutNote
                          cutout={cutouts[item.image]!}
                          on={!!item.cutout}
                          ar={ar}
                          turn={(on) => {
                            const image = item.image!;
                            const known = cutouts[image]?.id;
                            changeItem({ ...item, cutout: on ? (known ?? null) : null });
                            setCutout(item.id, image, on);
                          }}
                        />
                      )}
                    </div>
                    {upload?.status === 'failed' && !item.image && (
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => retryUpload(item.id)}
                      >
                        {ar ? 'جرّب تاني' : 'Retry'}
                      </button>
                    )}
                    <label className="me-row-price">
                      <span className="sr-only">{ar ? 'السعر بالجنيه' : 'Price (EGP)'}</span>
                      <input
                        inputMode="decimal"
                        dir="ltr"
                        autoComplete="off"
                        data-field={`item-${item.id}-price`}
                        disabled={!!item.sizes?.length}
                        title={
                          item.sizes?.length
                            ? ar
                              ? 'الأسعار في أحجام الصنف'
                              : 'Prices are in the item’s sizes'
                            : undefined
                        }
                        placeholder={ar ? 'السعر' : 'Price'}
                        value={prices[item.id] ?? priceInput(item.price)}
                        aria-invalid={priceError ? true : undefined}
                        onChange={(event) => typePrice(item, event.target.value)}
                        onBlur={() => tidyPrice(item)}
                      />
                    </label>
                    <label className="me-switch me-row-switch" title={ar ? 'متاح' : 'Available'}>
                      <input
                        type="checkbox"
                        role="switch"
                        checked={item.available}
                        aria-label={
                          (name || (ar ? 'الصنف' : 'Item')) + (ar ? ': متاح' : ': available')
                        }
                        onChange={(event) =>
                          changeItem({ ...item, available: event.target.checked })
                        }
                      />
                      <span aria-hidden="true">
                        {item.available ? (ar ? 'متاح' : 'On') : ar ? 'خلص' : 'Out'}
                      </span>
                    </label>
                    <span className="me-order">
                      <button
                        type="button"
                        className="me-icon-button"
                        aria-label={ar ? 'طلّع الصنف فوق' : 'Move item up'}
                        disabled={itemIndex === 0}
                        onClick={() => moveItem(item.id, category.id, itemIndex - 1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="me-icon-button"
                        aria-label={ar ? 'نزّل الصنف تحت' : 'Move item down'}
                        disabled={itemIndex === category.items.length - 1}
                        onClick={() => moveItem(item.id, category.id, itemIndex + 1)}
                      >
                        ↓
                      </button>
                    </span>
                    {priceError && <small className="me-error me-row-error">{priceError}</small>}
                  </li>
                );
              })}
            </ul>
          )}
          {category.hours && (
            <div className="me-hours">
              <span>{ar ? 'القسم بيظهر للزباين' : 'Customers see this category'}</span>
              {(['from', 'to'] as const).map((edge) => (
                <label key={edge}>
                  <span>{edge === 'from' ? (ar ? 'من' : 'from') : ar ? 'لحد' : 'to'}</span>
                  <input
                    type="time"
                    value={category.hours![edge]}
                    onChange={(event) =>
                      event.target.value &&
                      updateCategory({
                        ...category,
                        hours: { ...category.hours!, [edge]: event.target.value.slice(0, 5) },
                      })
                    }
                  />
                </label>
              ))}
              <button
                type="button"
                className="text-button"
                onClick={() => updateCategory({ ...category, hours: undefined })}
              >
                {ar ? 'خليه طول اليوم' : 'Show all day'}
              </button>
            </div>
          )}
          <div className="me-category-actions">
            <button
              type="button"
              className="secondary small"
              disabled={category.items.length >= 40 || itemCount >= 240}
              onClick={() => openNewItem(category.id)}
            >
              {ar ? '+ ضيف صنف' : '+ Add item'}
            </button>
            <PhotoPick
              ar={ar}
              aspect={1}
              multiple
              className="text-button"
              label={ar ? 'أصناف من صور' : 'Items from photos'}
              onMany={(files) => void addPhotos(category, files)}
            />
            {!category.hours && (
              <button
                type="button"
                className="text-button"
                onClick={() =>
                  updateCategory({ ...category, hours: { from: '08:00', to: '12:00' } })
                }
              >
                {ar ? 'مواعيد القسم' : 'Set hours'}
              </button>
            )}
            {confirming === category.id ? (
              <span className="me-confirm" role="group">
                <span>
                  {ar
                    ? `هيتحذف القسم ومعاه ${arCount(category.items.length, 'item')}.`
                    : `This deletes the category and its ${category.items.length} item${category.items.length === 1 ? '' : 's'}.`}
                </span>
                <HoldButton
                  className="danger small"
                  onConfirm={() => removeCategory(category, index)}
                  holdLabel={ar ? 'استمر في الضغط…' : 'Keep holding…'}
                >
                  {ar ? 'اضغط مطوّلًا: احذف القسم' : 'Hold to delete category'}
                </HoldButton>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setConfirming(undefined)}
                >
                  {ar ? 'لأ' : 'Cancel'}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="text-button me-danger-text"
                onClick={() =>
                  category.items.length
                    ? setConfirming(category.id)
                    : removeCategory(category, index)
                }
              >
                {ar ? 'احذف القسم' : 'Remove category'}
              </button>
            )}
          </div>
        </section>
      ))}
      <button
        type="button"
        className="secondary"
        disabled={menu.categories.length >= 20}
        onClick={newCategory}
      >
        {ar ? '+ قسم جديد' : '+ New category'}
      </button>
    </div>
  );

  const updateOffer = (offer: MenuOffer) =>
    setMenu({ ...menu, offers: offers.map((entry) => (entry.id === offer.id ? offer : entry)) });
  const datesProblem = (offer: MenuOffer) =>
    problems.find((entry) => entry.field === `offer-${offer.id}-dates`)?.message;
  const offersPanel = (
    <div className="me-offers">
      <p className="muted">
        {ar
          ? 'لحد 5 صور بتظهر أول ما الزبون يفتح المنيو، وبتتقلب لوحدها. العنوان والسطر والسعر والتواريخ كلهم اختياري.'
          : 'Up to 5 pictures shown first when customers open the menu, turning by themselves. Title, line, price and dates are all optional.'}
      </p>
      {offers.map((offer, index) => (
        <article key={offer.id} className="me-offer">
          <img src={imageUrl(offer.image)} alt="" />
          <div className="me-offer-fields">
            {offerState(offer) !== 'live' && (
              <span className="badge me-badge-off">
                {offerState(offer) === 'ended'
                  ? ar
                    ? 'خلص، ومش ظاهر للزباين'
                    : 'Ended, hidden from customers'
                  : ar
                    ? 'لسه مابدأش'
                    : 'Not started yet'}
              </span>
            )}
            <label className="me-field">
              <span>{ar ? 'العنوان' : 'Title'}</span>
              <input
                maxLength={80}
                value={offer.title[lang]}
                onChange={(event) =>
                  updateOffer({ ...offer, title: { ...offer.title, [lang]: event.target.value } })
                }
              />
            </label>
            <label className="me-field">
              <span>{ar ? 'سطر صغير' : 'Short line'}</span>
              <input
                maxLength={140}
                value={offer.subtitle[lang]}
                onChange={(event) =>
                  updateOffer({
                    ...offer,
                    subtitle: { ...offer.subtitle, [lang]: event.target.value },
                  })
                }
              />
            </label>
            {otherNames[offer.id] || offer.title[other] || offer.subtitle[other] ? (
              (['title', 'subtitle'] as const).map((key) => (
                <label key={key} className="me-field">
                  <span>
                    {key === 'title'
                      ? ar
                        ? 'العنوان بالإنجليزي'
                        : 'Title in Arabic'
                      : ar
                        ? 'السطر الصغير بالإنجليزي'
                        : 'Short line in Arabic'}
                  </span>
                  <input
                    lang={other}
                    dir={other === 'ar' ? 'rtl' : 'ltr'}
                    maxLength={key === 'title' ? 80 : 140}
                    value={offer[key][other]}
                    onChange={(event) =>
                      updateOffer({
                        ...offer,
                        [key]: { ...offer[key], [other]: event.target.value },
                      })
                    }
                  />
                </label>
              ))
            ) : (
              <button
                type="button"
                className="text-button me-more"
                onClick={() => setOtherNames({ ...otherNames, [offer.id]: true })}
              >
                {ar ? '+ العرض بالإنجليزي' : '+ This offer in Arabic'}
              </button>
            )}
            <label className="me-field">
              <span>
                {ar
                  ? 'لما الزبون يدوس عليه يفتح (اختياري)'
                  : 'Opens an item when tapped (optional)'}
              </span>
              <select
                value={offer.item ?? ''}
                onChange={(event) => updateOffer({ ...offer, item: event.target.value || null })}
              >
                <option value="">{ar ? 'ولا حاجة' : 'Nothing'}</option>
                {menu.categories.flatMap((category) =>
                  category.items.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {menuText(entry.name, lang) || (ar ? 'صنف من غير اسم' : 'Unnamed item')}
                    </option>
                  )),
                )}
              </select>
            </label>
            <div className="me-field-row">
              <label className="me-field">
                <span>{ar ? 'السعر (اختياري)' : 'Price (optional)'}</span>
                <input
                  inputMode="decimal"
                  dir="ltr"
                  data-field={`offer-${offer.id}-price`}
                  value={prices[offer.id] ?? (offer.price == null ? '' : priceInput(offer.price))}
                  aria-invalid={errorFor(`offer-${offer.id}-price`, offer.id) ? true : undefined}
                  onChange={(event) => {
                    const text = event.target.value;
                    setPrices({ ...prices, [offer.id]: text });
                    const cents = parsePrice(text);
                    if (!text.trim()) updateOffer({ ...offer, price: null });
                    else if (cents !== undefined) updateOffer({ ...offer, price: cents });
                  }}
                  onBlur={() => tidyPrice(offer)}
                />
                {errorFor(`offer-${offer.id}-price`, offer.id) && (
                  <small className="me-error">
                    {errorFor(`offer-${offer.id}-price`, offer.id)}
                  </small>
                )}
              </label>
              <label className="me-field">
                <span>{ar ? 'يبدأ' : 'Starts'}</span>
                <input
                  type="date"
                  value={offer.startsOn ?? ''}
                  max={offer.endsOn ?? undefined}
                  onChange={(event) =>
                    updateOffer({ ...offer, startsOn: event.target.value || null })
                  }
                />
              </label>
              <label className="me-field">
                <span>{ar ? 'ينتهي' : 'Ends'}</span>
                <input
                  type="date"
                  data-field={`offer-${offer.id}-dates`}
                  aria-invalid={datesProblem(offer) ? true : undefined}
                  value={offer.endsOn ?? ''}
                  min={offer.startsOn ?? undefined}
                  onChange={(event) =>
                    updateOffer({ ...offer, endsOn: event.target.value || null })
                  }
                />
                {datesProblem(offer) && <small className="me-error">{datesProblem(offer)}</small>}
              </label>
            </div>
            <div className="me-offer-actions">
              <button
                type="button"
                className="me-icon-button"
                aria-label={ar ? 'قدّم العرض' : 'Move offer earlier'}
                disabled={index === 0}
                onClick={() => setMenu({ ...menu, offers: moveTo(offers, index, index - 1) })}
              >
                ↑
              </button>
              <button
                type="button"
                className="me-icon-button"
                aria-label={ar ? 'أخّر العرض' : 'Move offer later'}
                disabled={index === offers.length - 1}
                onClick={() => setMenu({ ...menu, offers: moveTo(offers, index, index + 1) })}
              >
                ↓
              </button>
              {offer.price != null && <bdi className="muted">{formatPrice(offer.price, lang)}</bdi>}
              <button
                type="button"
                className="text-button me-danger-text"
                onClick={() => {
                  setMenu({ ...menu, offers: offers.filter((entry) => entry.id !== offer.id) });
                  setRemoved({
                    kind: 'offer',
                    index,
                    offer,
                    name: menuText(offer.title, lang) || (ar ? 'العرض' : 'the offer'),
                  });
                }}
              >
                {ar ? 'احذف العرض' : 'Delete offer'}
              </button>
            </div>
          </div>
        </article>
      ))}
      {pendingOffers.map(([id, upload]) => (
        <article key={id} className="me-offer pending">
          <img src={upload.preview} alt="" />
          <div className="me-offer-fields">
            {upload.status === 'failed' ? (
              <p className="me-error" role="alert">
                {(ar ? 'الصورة ماترفعتش. ' : 'The picture didn’t upload. ') + (upload.error ?? '')}{' '}
                <button type="button" className="text-button" onClick={() => retryUpload(id)}>
                  {ar ? 'جرّب تاني' : 'Try again'}
                </button>
              </p>
            ) : (
              <p role="status">{ar ? 'الصورة بتترفع…' : 'Uploading picture…'}</p>
            )}
          </div>
        </article>
      ))}
      {offers.length + pendingOffers.length < 5 && (
        <PhotoPick
          ar={ar}
          aspect={16 / 9}
          label={ar ? '+ ضيف عرض بصورة' : '+ Add an offer picture'}
          onPicked={(photo) => startUpload(crypto.randomUUID(), photo, 'offer')}
        />
      )}
      <label className="me-switch">
        <input
          type="checkbox"
          role="switch"
          checked={menu.autoplay !== false}
          onChange={(event) => setMenu({ ...menu, autoplay: event.target.checked })}
        />
        <span>{ar ? 'قلّب العروض لوحدها كل 5 ثواني' : 'Turn offers every 5 seconds'}</span>
      </label>
    </div>
  );

  const theme = menu.theme;
  const lookPanel = (
    <div className="me-look">
      <div className="me-field">
        <span>{ar ? 'اسم المنيو' : 'Menu name'}</span>
        {nameInput(
          menu.title,
          (title) => setMenu({ ...menu, title }),
          'title',
          ar ? 'اسم المنيو' : 'Menu name',
          'title',
        )}
      </div>
      <label className="me-field">
        <span>{ar ? 'سطر تحت الاسم (اختياري)' : 'Line under the name (optional)'}</span>
        <input
          maxLength={300}
          lang={lang}
          dir={ar ? 'rtl' : 'ltr'}
          value={menu.description[lang]}
          onChange={(event) =>
            setMenu({ ...menu, description: { ...menu.description, [lang]: event.target.value } })
          }
        />
      </label>
      <fieldset className="me-choices me-segment">
        <legend>{ar ? 'الأسعار المكتوبة' : 'The prices shown'}</legend>
        {(
          [
            [undefined, ar ? 'من غير توضيح' : 'Say nothing'],
            ['final', ar ? 'نهائية، شاملة الضريبة والخدمة' : 'Final, tax and service included'],
            ['plus', ar ? 'بيتضاف عليها ضريبة وخدمة' : 'Tax and service are added'],
          ] as const
        ).map(([value, label]) => (
          <label key={value ?? 'none'} className="me-choice">
            <input
              type="radio"
              name="menu-price-note"
              checked={menu.priceNote === value}
              onChange={() => setMenu({ ...menu, priceNote: value })}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {menu.priceNote === 'plus' && (
        <p className="notice warning" role="note">
          {ar
            ? 'قانون حماية المستهلك في مصر بيطلب إن السعر المعلن يكون شامل الضريبة. راجع محاسبك قبل ما تنشر أسعار بيتضاف عليها.'
            : 'Consumer law in Egypt asks for announced prices to include tax. Check with your accountant before publishing prices that get more added.'}
        </p>
      )}
      <LookSettings
        menu={menu}
        setMenu={setMenu}
        lang={lang}
        brand={brand}
        ordering={state.ordering}
        imageUrl={imageUrl}
        logoUrl={logoUrl}
        heroUpload={Object.values(uploads).find((upload) => upload.kind === 'hero')}
        pickHero={(photo) => startUpload('hero-' + crypto.randomUUID(), photo, 'hero')}
      />
      <fieldset className="me-choices me-lettering">
        <legend>{ar ? 'الخط' : 'Lettering'}</legend>
        {(
          [
            ['style', ar ? 'خط القالب' : 'The template’s own'],
            ['shop', ar ? 'خط المحل' : 'The shop font'],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="me-choice">
            <input
              type="radio"
              name="menu-lettering"
              checked={(menu.lettering ?? 'style') === value}
              onChange={() => setMenu({ ...menu, lettering: value })}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {(framedItems.length > 0 || cutting) && (
        <div className="me-cut-all">
          <p>
            {ar
              ? `${framedItems.length} من الصور لسه بخلفيتها. شيل الخلفية والمنتج يبان واقف لوحده.`
              : `${framedItems.length} of your photos still have a background. Remove it and the product stands on its own.`}
          </p>
          <button
            type="button"
            className="secondary small"
            disabled={cutting}
            onClick={() =>
              track(
                (async () => {
                  for (const item of framedItems) {
                    declined.current.delete(item.image!);
                    await removeBackground(item.id, item.image!);
                  }
                })(),
              )
            }
          >
            {cutting
              ? ar
                ? 'بنشيل الخلفيات…'
                : 'Removing backgrounds…'
              : ar
                ? 'شيل الخلفية من الكل'
                : 'Remove all backgrounds'}
          </button>
        </div>
      )}
      <section className="me-identity">
        <h3>{ar ? 'هوية المحل' : 'Shop identity'}</h3>
        <div className="me-identity-row">
          {logoUrl ? (
            <img src={logoUrl} alt="" />
          ) : (
            <span className="me-identity-logo">{Array.from(brand.name)[0]}</span>
          )}
          {[look.primary, look.accent, look.surface].map((color) => (
            <span key={color} className="me-swatch" style={{ background: color }} title={color} />
          ))}
          <span className="me-identity-font">{look.font}</span>
        </div>
        <p className="muted">
          {theme
            ? ar
              ? 'المنيو دي ليها ألوان وخط مختلفين عن هوية المحل.'
              : 'This menu uses its own colors and font instead of the shop identity.'
            : ar
              ? 'المنيو بتاخد اللوجو والألوان والخط من هوية المحل، زي كارت الولاء.'
              : 'The menu takes the logo, colors and font from the shop identity, like the loyalty card.'}
        </p>
        {onOpenBrand && !readOnly && (
          <button type="button" className="secondary small" onClick={onOpenBrand}>
            {ar ? 'عدّل هوية المحل' : 'Edit shop identity'}
          </button>
        )}
        <label className="me-switch">
          <input
            type="checkbox"
            role="switch"
            checked={!!theme}
            onChange={(event) =>
              setMenu({
                ...menu,
                theme: event.target.checked
                  ? {
                      primary: brand.primary,
                      accent: brand.accent,
                      surface: brand.surface,
                      font: brand.font,
                    }
                  : null,
              })
            }
          />
          <span>{ar ? 'ألوان مختلفة للمنيو دي بس' : 'Different colors for this menu only'}</span>
        </label>
        {theme && (
          <div className="me-theme">
            <div className="form-grid">
              {(
                [
                  ['primary', ar ? 'الأساسي' : 'Primary'],
                  ['accent', ar ? 'التمييز' : 'Accent'],
                  ['surface', ar ? 'الخلفية' : 'Background'],
                ] as const
              ).map(([key, label]) => (
                <ColorField
                  key={key}
                  name={'menu-' + key}
                  label={label}
                  value={theme[key]}
                  onChange={(value) => setMenu({ ...menu, theme: { ...theme, [key]: value } })}
                />
              ))}
            </div>
            <FontPicker
              ar={ar}
              name="menu-font"
              sample={brand.name}
              value={theme.font}
              onChange={(font) =>
                // Choosing a font means seeing it, not the style's own lettering.
                setMenu({ ...menu, lettering: 'shop', theme: { ...theme, font } })
              }
            />
            <button
              type="button"
              className="text-button"
              onClick={() => setMenu({ ...menu, theme: null })}
            >
              {ar ? 'ارجع لهوية المحل' : 'Back to the shop identity'}
            </button>
          </div>
        )}
      </section>
    </div>
  );

  const sharePanel =
    state.publicUrl && state.published ? (
      <div className="me-share">
        <img src={qrPath} alt={ar ? 'QR المنيو' : 'Menu QR code'} width={168} height={168} />
        <div>
          <p className="muted">{ar ? 'رابط المنيو' : 'Menu link'}</p>
          <bdi className="url-box" dir="ltr">
            {state.publicUrl}
          </bdi>
          <div className="me-toolbar">
            <button
              type="button"
              className="secondary small"
              onClick={() =>
                void navigator.clipboard?.writeText(state.publicUrl!).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2500);
                })
              }
            >
              {copied ? (ar ? 'اتنسخ ✓' : 'Copied ✓') : ar ? 'انسخ الرابط' : 'Copy link'}
            </button>
            <a className="secondary small" href={state.publicUrl} target="_blank" rel="noreferrer">
              {ar ? 'افتح المنيو' : 'Open menu'}
            </a>
            {branches.length <= 1 && (
              <a
                className="secondary small"
                href={qrPath + (branches[0] ? '?branch=' + branches[0].id : '')}
                download="perks-menu-qr.png"
              >
                {ar ? 'نزّل الـQR' : 'Download QR'}
              </a>
            )}
          </div>
          {branches.length > 1 && (
            <div className="me-branch-qr">
              <p className="muted">
                {ar
                  ? 'حط في كل فرع الـQR بتاعه، عشان الطلب يوصل للفرع الصح.'
                  : 'Put each branch’s own QR in that branch, so orders reach the right branch.'}
              </p>
              <div className="me-toolbar">
                {branches.map((branch) => (
                  <a
                    key={branch.id}
                    className="secondary small"
                    href={qrPath + '?branch=' + branch.id}
                    download={
                      'perks-menu-qr-' + branch.name.replace(/[^\p{L}\p{N}]+/gu, '-') + '.png'
                    }
                  >
                    {(ar ? 'QR فرع ' : 'QR for ') + branch.name}
                  </a>
                ))}
              </div>
            </div>
          )}
          {state.ordering && (
            <TableCodes lang={lang} qrPath={qrPath} shop={brand.name} branches={branches} />
          )}
          {!readOnly && (
            <div className="me-unpublish">
              {confirmUnpublish ? (
                <p className="me-confirm" role="group">
                  <span>
                    {ar
                      ? 'الرابط والـQR هيتقفلوا للزباين. متأكد؟'
                      : 'The link and QR will close for customers. Sure?'}
                  </span>
                  <button
                    type="button"
                    className="danger small"
                    disabled={busy}
                    onClick={() => void act('unpublish')}
                  >
                    {ar ? 'ألغي النشر' : 'Unpublish'}
                  </button>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setConfirmUnpublish(false)}
                  >
                    {ar ? 'لأ' : 'Cancel'}
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  className="text-button me-danger-text"
                  onClick={() => setConfirmUnpublish(true)}
                >
                  {ar ? 'إلغاء النشر' : 'Unpublish'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    ) : (
      <p className="me-empty">
        {ar
          ? 'المنيو لسه مش منشورة. انشرها الأول، وهنا هتلاقي الـQR والرابط.'
          : 'The menu isn’t published yet. Publish it first; the QR and link will be here.'}
      </p>
    );

  const view = (
    <MenuView
      menu={
        hasItems && sample === 'mine'
          ? menu
          : withSampleItems(menu, sample === 'mine' ? 'mixed' : sample)
      }
      lang={preview}
      brand={brand}
      imageUrl={imageUrl}
      logoUrl={logoUrl}
      loyalty={state.loyalty}
      ordering={state.ordering}
      branches={state.branches}
      branch={previewBranch}
      chooseBranch={setPreviewBranch}
      actions={
        <button
          type="button"
          lang={preview === 'ar' ? 'en' : 'ar'}
          aria-label={preview === 'ar' ? 'English' : 'العربية'}
          onClick={() => setPreview(preview === 'ar' ? 'en' : 'ar')}
        >
          {preview === 'ar' ? 'EN' : 'ع'}
        </button>
      }
    />
  );

  return (
    <section ref={root} className="panel me-studio" aria-labelledby="me-title">
      <header className="me-header">
        <div>
          <h2 id="me-title">{ar ? 'المنيو الرقمي' : 'Digital menu'}</h2>
          <div className="me-state" aria-live="polite" data-testid="menu-state">
            {!draft && (
              <span className={'badge ' + (state.published ? 'me-badge-live' : 'me-badge-off')}>
                {state.published
                  ? ar
                    ? 'منشورة للزباين'
                    : 'Live'
                  : ar
                    ? 'مش منشورة'
                    : 'Not published'}
              </span>
            )}
            {saveLine}
          </div>
        </div>
      </header>
      {readOnly && (
        <p className="notice" role="note">
          {ar
            ? 'معاينة الإدارة للقراءة بس. الحفظ والنشر من حساب صاحب المحل.'
            : 'Admin preview is read-only. Saving and publishing happen from the owner account.'}
        </p>
      )}
      {state.level === 'display' && onOpenPlan && !readOnly && (
        <div className="notice me-ordering" role="note">
          <span>
            {ar
              ? 'الطلب من المنيو محتاج إضافة. دلوقتي الزبون بيتفرّج على الأصناف والأسعار بس.'
              : 'Ordering from the menu needs an add-on. For now customers only see items and prices.'}
          </span>
          <button type="button" className="secondary small" onClick={onOpenPlan}>
            {ar ? 'شوف السعر واطلبها' : 'See the price and add it'}
          </button>
        </div>
      )}
      {state.level === 'orders' && !state.ordering && (
        <p className="notice warning" role="note">
          {ar
            ? 'الطلب من المنيو واقف لحد ما الاشتراك يتجدد. الزبون شايف الأصناف والأسعار بس.'
            : 'Menu orders are stopped until the subscription is renewed. Customers only see items and prices.'}
        </p>
      )}
      {restored && (
        <p className="notice" role="status">
          {ar
            ? 'رجّعنا التعديلات اللي ماكانتش اتحفظت لما خرجت من الصفحة.'
            : 'We brought back the edits that weren’t saved when you left this page.'}
        </p>
      )}
      {olderBackup && (
        <div className="notice" role="alert">
          <p>
            {ar
              ? 'عندك تعديلات على الجهاز ده ماتحفظتش، بس المنيو اتغيرت من مكان تاني من ساعتها. لو رجّعتها هتحل محل النسخة المحفوظة.'
              : 'This device has edits that weren’t saved, but the menu changed elsewhere since. Bringing them back replaces the saved version.'}
          </p>
          <div className="me-toolbar">
            <button
              type="button"
              className="secondary small"
              onClick={() => {
                setMenu(olderBackup.menu);
                setPrices(olderBackup.prices);
                writeBackup(olderKey, undefined);
                setOlderBackup(undefined);
              }}
            >
              {ar ? 'رجّع تعديلاتي' : 'Bring my edits back'}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                writeBackup(olderKey, undefined);
                setOlderBackup(undefined);
              }}
            >
              {ar ? 'امسحها' : 'Discard them'}
            </button>
          </div>
        </div>
      )}
      <div className="me-columns">
        <div className="me-main">
          <div
            className="me-tabs"
            role="tablist"
            aria-label={ar ? 'أجزاء المنيو' : 'Menu sections'}
          >
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={'me-tab-' + key}
                aria-selected={tab === key}
                aria-controls="me-panel"
                onClick={() => setTab(key)}
              >
                {label}
                {key === 'offers' && offers.length > 0 && (
                  <span className="me-tab-count">{offers.length}</span>
                )}
              </button>
            ))}
          </div>
          <fieldset
            id="me-panel"
            role="tabpanel"
            aria-labelledby={'me-tab-' + tab}
            className="me-panel"
            disabled={busy || readOnly}
          >
            {tab === 'items'
              ? itemsPanel
              : tab === 'offers'
                ? offersPanel
                : tab === 'look'
                  ? lookPanel
                  : sharePanel}
          </fieldset>
          {showErrors && incomplete && (
            <div className="me-problems" role="alert">
              <ul>
                {problems.slice(0, 3).map((entry) => (
                  <li key={entry.field}>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => reveal(entry.field)}
                    >
                      {entry.summary}
                    </button>
                  </li>
                ))}
              </ul>
              {problems.length > 3 && (
                <p>{ar ? `و${problems.length - 3} كمان.` : `And ${problems.length - 3} more.`}</p>
              )}
            </div>
          )}
          {problem && (
            <div className="notice error" role="alert">
              <p>{problem}</p>
              {conflict && (
                <button
                  type="button"
                  className="secondary small"
                  onClick={() => {
                    setProblem('');
                    setConflict(false);
                    setAutosave('idle');
                    setFailedEdit(undefined);
                    setState(undefined);
                    retry(attempt + 1);
                  }}
                >
                  {ar ? 'حمّل أحدث نسخة' : 'Load the latest version'}
                </button>
              )}
            </div>
          )}
          {status && (
            <p className="notice success" role="status">
              {status}
            </p>
          )}
        </div>
        <aside
          className="me-preview"
          aria-label={ar ? 'معاينة زي ما الزبون هيشوفها' : 'Preview as customers see it'}
        >
          <p className="me-preview-label">
            {hasItems
              ? ar
                ? 'زي ما الزبون هيشوفها'
                : 'As customers see it'
              : ar
                ? 'أصناف للتجربة بس، مش هتتنشر'
                : 'Sample items, never published'}
          </p>
          <div className="me-preview-tools">
            <label>
              <span className="sr-only">
                {ar ? 'الصور في المعاينة' : 'Pictures in the preview'}
              </span>
              <select
                value={hasItems || sample !== 'mine' ? sample : 'mixed'}
                onChange={(event) => setSample(event.target.value as SampleKind | 'mine')}
              >
                {hasItems && <option value="mine">{ar ? 'أصنافي' : 'My items'}</option>}
                {sampleKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {
                      {
                        mixed: ar ? 'تجربة: صور متنوعة' : 'Sample: mixed photos',
                        cutouts: ar ? 'تجربة: من غير خلفية' : 'Sample: no background',
                        studio: ar ? 'تجربة: خلفية سادة' : 'Sample: plain backgrounds',
                        photos: ar ? 'تجربة: صور حقيقية' : 'Sample: real photos',
                        none: ar ? 'تجربة: من غير صور' : 'Sample: no pictures',
                      }[kind]
                    }
                  </option>
                ))}
              </select>
            </label>
            <div
              className="me-screen-sizes"
              role="group"
              aria-label={ar ? 'حجم الموبايل' : 'Phone size'}
            >
              {(['small', 'medium', 'large'] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={screen === size}
                  onClick={() => setScreen(size)}
                >
                  {
                    {
                      small: ar ? 'صغير' : 'Small',
                      medium: ar ? 'وسط' : 'Medium',
                      large: ar ? 'كبير' : 'Large',
                    }[size]
                  }
                </button>
              ))}
            </div>
          </div>
          <div className={'me-phone ' + screen}>{view}</div>
        </aside>
      </div>
      {!readOnly && (
        <div className="me-bar">
          {removed && (
            <p className="me-undo" role="status">
              <span>{ar ? `اتحذف «${removed.name}».` : `Deleted “${removed.name}”.`}</span>
              {canUndo && (
                <button type="button" className="secondary small" onClick={undo}>
                  {ar ? 'تراجع' : 'Undo'}
                </button>
              )}
            </p>
          )}
          <div className="me-bar-row">
            <button
              type="button"
              className="secondary me-see"
              onClick={() => previewDialog.current?.showModal()}
            >
              {ar ? 'شوف المنيو' : 'See menu'}
            </button>
            <span className="me-bar-state">
              {uploading ? (ar ? 'الصور بتترفع…' : 'Photos uploading…') : saveLine}
            </span>
            {draft ? (
              draft.footer
            ) : (
              <button
                type="button"
                className="primary me-publish"
                disabled={
                  busy ||
                  uploading ||
                  !hasItems ||
                  (state.published && !state.hasUnpublishedChanges && !dirty)
                }
                onClick={() => {
                  // What customers are about to see is read once before it goes out.
                  if (state.published && changes.length && !incomplete) setReviewing(true);
                  else void act('publish');
                }}
              >
                {state.published
                  ? ar
                    ? 'انشر التعديلات'
                    : 'Publish changes'
                  : ar
                    ? 'انشر المنيو'
                    : 'Publish menu'}
                {state.published && changes.length > 0 && (
                  <span className="me-changes">{changes.length}</span>
                )}
              </button>
            )}
          </div>
        </div>
      )}
      {reviewing && (
        <div className="modal-backdrop">
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="me-review-title"
          >
            <h2 id="me-review-title">
              {ar ? 'اللي هيتغيّر عند الزباين' : 'What customers will see change'}
            </h2>
            <ul className="me-review">
              {changes.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
            <div className="form-actions">
              <button
                type="button"
                className="secondary"
                data-dialog-close
                disabled={busy}
                onClick={() => setReviewing(false)}
              >
                {ar ? 'كمّل تعديل' : 'Keep editing'}
              </button>
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => void act('publish')}
              >
                {busy ? (ar ? 'بيتنشر…' : 'Publishing…') : ar ? 'انشر' : 'Publish'}
              </button>
            </div>
          </section>
        </div>
      )}
      <dialog ref={previewDialog} className="me-preview-dialog" aria-label={ar ? 'المنيو' : 'Menu'}>
        <div className="me-preview-bar">
          <button
            type="button"
            className="me-preview-close"
            onClick={() => previewDialog.current?.close()}
          >
            {ar ? 'ارجع للتعديل' : 'Back to editing'}
          </button>
          <span>{ar ? 'معاينة، زي ما الزبون هيشوفها' : 'Preview, as customers see it'}</span>
        </div>
        <div className="me-preview-scroll">{view}</div>
      </dialog>
      {sheet && (
        <ItemSheet
          key={sheet.itemId}
          sheet={sheet}
          menu={menu}
          lang={lang}
          prices={prices}
          upload={uploads[sheet.itemId]}
          imageUrl={imageUrl}
          cutouts={cutouts}
          setCutout={setCutout}
          errorFor={errorFor}
          close={() => setSheet(undefined)}
          changeItem={changeItem}
          moveItem={(itemId, categoryId) => moveItem(itemId, categoryId)}
          typePrice={typePrice}
          tidyPrice={tidyPrice}
          addItem={(categoryId, item, more) => {
            const category = menu.categories.find((entry) => entry.id === categoryId);
            if (!category || category.items.length >= 40 || itemCount >= 240) return;
            updateCategory({ ...category, items: [...category.items, item] });
            setSheet(more ? { mode: 'new', categoryId, itemId: crypto.randomUUID() } : undefined);
          }}
          removeItem={removeItem}
          startUpload={(id, photo) => startUpload(id, photo)}
          retryUpload={retryUpload}
        />
      )}
    </section>
  );
}
