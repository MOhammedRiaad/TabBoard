// Landing-page screenshots of New task from tabs and Summarize open tabs, from the real built extension with demo data.
// Run: npm run build && npm run screenshots
// Output: landing-page/images/6-task-from-tabs(-dark).png and 7-study-note(-dark).png (1280×800)
// Like the Organize tabs screenshot, these show example AI answers, because automated browsers can't run the browser's
// built-in model. The dialogs, and the checks on the answers, are the real ones.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { expect, siteOn, test } from '../fixtures';

const LANDING_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'landing-page', 'images');
const SIZE = { width: 1280, height: 800 };

const SHOP_PAGES: Record<string, string> = {
    'https://stripe.com/pricing': 'Pricing & fees | Stripe',
    'https://www.paddle.com/pricing': 'Pricing | Paddle',
    'https://docs.stripe.com/tax': 'Stripe Tax | Stripe Documentation',
};

/** Pages of e2e/pages, which the fixture serves on any *.test host */
const STUDY_PAGES = [
    siteOn('dns-guide.test', 'dns-caching'),
    siteOn('ttl-guide.test', 'dns-ttl'),
    siteOn('resolver-notes.test', 'negative-caching'),
];

const DRAFT = {
    title: 'Compare Stripe and Paddle fees',
    description: 'Work out which provider is cheaper for the Q4 pricing page once tax is included.',
    priority: 'high',
    steps: ['List the fees of each provider', 'Check how each one handles EU VAT', 'Pick one and note why'],
};

/** Example key points per page title; each one is worded from that page, so it passes the app's grounding checks */
const POINTS: Record<string, { text: string; topic: string }[]> = {
    'DNS caching explained': [
        {
            text: 'DNS caching keeps the answers a resolver has already received, so a repeated lookup does not need another round trip.',
            topic: 'DNS caching',
        },
        {
            text: 'Caching happens in the browser, the operating system, the home router and the recursive resolver.',
            topic: 'DNS caching',
        },
    ],
    'How TTL values control DNS caching': [
        {
            text: 'A resolver may keep a DNS record for its time to live, then it must ask the authoritative server again.',
            topic: 'DNS caching',
        },
    ],
    'Caching missing names': [
        { text: 'Negative caching means a resolver remembers that a name does not exist.', topic: 'Negative caching' },
        {
            text: 'Resolvers usually cap a negative answer at a few hours so that a newly created name becomes visible soon.',
            topic: 'Negative caching',
        },
    ],
};

const COMBINED =
    'A resolver keeps the answers it has already received, so a repeated lookup does not need another round trip. ' +
    'It may keep a DNS record for its time to live, then it must ask the authoritative server again.';

const openView = (page: Page, route: string) => page.goto(page.url().replace(/#\/.*$/, `#/${route}`));

/** Stand-in for the browser's built-in model: answers each call by its response schema */
async function stubModel(app: Page) {
    await app.addInitScript(
        ({ draft, points, combined }) => {
            const answer = (input: string, fields: string[]) => {
                if (fields.includes('steps')) return draft;
                if (fields.includes('groups')) return { groups: [] };
                if (fields.includes('statements')) {
                    const labels = [...input.matchAll(/^([a-z]+) \(page \d+\): (.*)$/gm)];
                    const from = labels.filter(m => /already received|time to live/.test(m[2])).map(m => m[1]);
                    return { heading: 'How DNS caching works', statements: [{ text: combined, from }] };
                }
                const title = Object.keys(points).find(name => input.includes(name));
                return { points: title ? points[title] : [] };
            };
            const session = (): unknown => ({
                contextWindow: 100_000,
                measureContextUsage: async (text: string) => text.length,
                clone: async () => session(),
                prompt: async (input: string, options?: { responseConstraint?: { properties?: object } }) =>
                    JSON.stringify(answer(input, Object.keys(options?.responseConstraint?.properties ?? {}))),
                destroy() {},
            });
            (self as unknown as { LanguageModel: unknown }).LanguageModel = {
                availability: async () => 'available',
                create: async () => session(),
            };
        },
        { draft: DRAFT, points: POINTS, combined: COMBINED }
    );
}

async function shoot(page: Page, name: string) {
    await page.waitForTimeout(400); // let animations settle
    await page.screenshot({ path: path.join(LANDING_DIR, `${name}.png`) });
}

for (const scheme of ['light', 'dark'] as const) {
    const suffix = scheme === 'dark' ? '-dark' : '';

    test(`landing screenshot: new task from tabs (${scheme})`, async ({ app, context }) => {
        await context.route(/^https:\/\/(www\.|docs\.)?(stripe|paddle)\.com\//, route => {
            const title = SHOP_PAGES[route.request().url()] ?? 'Page';
            return route.fulfill({
                contentType: 'text/html; charset=utf-8',
                body: `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>`,
            });
        });
        await app.setViewportSize(SIZE);
        await app.emulateMedia({ colorScheme: scheme });
        await stubModel(app);
        await app.reload();
        for (const url of Object.keys(SHOP_PAGES)) await (await context.newPage()).goto(url);

        await openView(app, 'tasks');
        await app.bringToFront();
        await app.getByRole('button', { name: '✨ Task from tabs' }).click();
        const dialog = app.getByRole('dialog', { name: 'New task from tabs' });
        await expect(dialog.getByText('✨ Drafted on your device')).toBeVisible();
        await expect(dialog.getByRole('textbox', { name: 'Task title' })).toHaveValue(DRAFT.title);
        await shoot(app, `6-task-from-tabs${suffix}`);
    });

    test.describe(() => {
        test.use({ pageAccess: true });

        test(`landing screenshot: summarize open tabs (${scheme})`, async ({ app, context }) => {
            await app.setViewportSize(SIZE);
            await app.emulateMedia({ colorScheme: scheme });
            await stubModel(app);
            await app.reload();
            for (const url of STUDY_PAGES) await (await context.newPage()).goto(url);

            await openView(app, 'notes');
            await app.bringToFront();
            await app.getByRole('button', { name: '✨ Summarize open tabs' }).click();
            const dialog = app.getByRole('dialog', { name: 'Summarize open tabs' });
            await dialog.getByRole('button', { name: /^(✨ )?Summarize/ }).click();
            await expect(dialog.getByRole('button', { name: 'Create note' })).toBeEnabled({ timeout: 30_000 });
            await expect(dialog.getByRole('textbox', { name: 'Topic heading' }).first()).toHaveValue(
                'How DNS caching works'
            );
            await shoot(app, `7-study-note${suffix}`);
        });
    });
}
