import { beforeEach, describe, expect, it, vi } from 'vitest';

// «Поделиться итогами» (src/platform/shareCard.ts): по умолчанию - другу через окно Telegram с кнопкой
// «▶ Играть», история - своей кнопкой «В историю». Telegram, словарь и холст - понарошку.

const tg = vi.hoisted(() => ({
  story: true,
  message: true,
  shareStory: vi.fn((_url: string, _text: string) => true),
  shareMessage: vi.fn(async (_id: string) => true),
}));
vi.mock('../src/platform/telegram', () => ({
  canShareMessage: () => tg.message,
  canShareStory: () => tg.story,
  shareStory: tg.shareStory,
  shareMessage: tg.shareMessage,
  openTelegramLink: () => true,
  requestWriteAccess: () => undefined,
  startParam: () => '',
  telegramInitData: () => 'init',
  telegramUserId: () => 7,
}));
vi.mock('../src/i18n', () => ({ getLang: () => 'ru', t: (key: string) => key }));

// Холст понарошку: любой вызов рисования - ничего, картинка - короткий JPEG.
const ctx: object = new Proxy({}, { get: () => () => ctx, set: () => true });
vi.stubGlobal('document', {
  createElement: () => ({ width: 0, height: 0, getContext: () => ctx, toDataURL: () => 'data:image/jpeg;base64,QUJD' }),
});

const { shareDay, storyChoice } = await import('../src/platform/shareCard');

/** Что игра отправила на /api/card. */
let posts: Record<string, unknown>[] = [];
let n = 0;
beforeEach(() => {
  tg.story = true;
  tg.message = true;
  tg.shareStory.mockClear();
  tg.shareMessage.mockClear();
  posts = [];
  vi.stubGlobal('fetch', async (path: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as Record<string, unknown>;
    if (path !== '/api/card') return new Response('{}');
    posts.push(body);
    return new Response(JSON.stringify({ url: `https://x/api/card/${++n}.jpg`, ...(body.share ? { prepared: `prep${n}` } : {}), ...(body.send && !body.share ? { sent: true } : {}) }));
  });
});

const day = (d: number) => ({ day: d, shop: 'Ларёк', revenue: 1000 + d, week: 5000, served: 30, rating: 4.2 });

describe('«Поделиться итогами»: другу по умолчанию, история - своей кнопкой', () => {
  it('телефон с историями: «Поделиться» - окно Telegram с карточкой, а не история', async () => {
    expect(storyChoice()).toBe(true);
    expect(await shareDay(day(10), null)).toBe('message');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ share: true, send: true, lang: 'ru' });
    expect(tg.shareMessage).toHaveBeenCalledWith(`prep${n}`);
    expect(tg.shareStory).not.toHaveBeenCalled();
    // «В историю» следом - та же карточка, без новой картинки на сервер.
    expect(await shareDay(day(10), null, 'story')).toBe('story');
    expect(posts).toHaveLength(1);
    expect(tg.shareStory.mock.calls[0][0]).toBe(`https://x/api/card/${n}.jpg`);
  });

  it('сначала в историю, потом другу - окно сообщения уже готово', async () => {
    expect(await shareDay(day(11), null, 'story')).toBe('story');
    expect(posts[0]).toMatchObject({ share: true });
    expect(posts[0].send).toBeUndefined();
    expect(await shareDay(day(11), null)).toBe('message');
    expect(posts).toHaveLength(1);
    // Новый день - новая карточка.
    expect(await shareDay(day(12), null)).toBe('message');
    expect(posts).toHaveLength(2);
  });

  it('нет окна сообщений (старый Telegram) - как раньше: история, а без неё - карточка в чат', async () => {
    tg.message = false;
    expect(storyChoice()).toBe(false);
    expect(await shareDay(day(13), null)).toBe('story');
    expect(posts[0].share).toBeUndefined();
    tg.story = false;
    expect(await shareDay(day(14), null)).toBe('chat');
    expect(posts[1]).toMatchObject({ send: true });
    expect(tg.shareMessage).not.toHaveBeenCalled();
  });

  it('историй нет, окно есть - отдельной кнопки «В историю» нет, «Поделиться» - окно', async () => {
    tg.story = false;
    expect(storyChoice()).toBe(false);
    expect(await shareDay(day(15), null)).toBe('message');
  });
});
