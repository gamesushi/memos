import { createServer } from "node:http";
import { Code } from "@connectrpc/connect";
import { expect, test } from "@playwright/test";
import { apiHeaders, signIn } from "./session";

// Exercise the production client and the same disposable Memos instance as the offline suite.
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await signIn(page);
});

test("opens group shortcuts and saves a private plan on a small Japanese phone", async ({ page }) => {
  const headers = await apiHeaders(page);
  const space = await page.request.post("/api/spaces", { headers, data: { title: "小さなライブ部" } });
  const { name } = await space.json();
  const add = async (title: string, days: number) => {
    const start = Date.now() + days * 86400000;
    const response = await page.request.post(`/api/${name}/events`, {
      headers,
      data: {
        title,
        location: "東京",
        timeZone: "Asia/Tokyo",
        startTime: new Date(start).toISOString(),
        endTime: new Date(start + 3600000).toISOString(),
      },
    });
    expect(response.ok()).toBe(true);
  };
  await add("昼の部", 1);
  await add("夜の部", 3);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => localStorage.setItem("memos-locale", "ja"));
  const home = () => page.goto("/" + name);
  await home();
  await page.getByRole("link", { name: /推し活のお知らせ/ }).click();
  await expect(page.getByRole("heading", { name: "推し活のお知らせ" })).toBeVisible();
  await page.getByRole("button", { name: "写真", exact: true }).click();
  await expect(page.getByRole("button", { name: "写真", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await home();
  const dialog = page.getByRole("dialog");
  const action = (name: string) => dialog.getByRole("button", { name, exact: true });
  await expect(page.getByRole("link", { name: /明日.*昼の部/ })).toBeVisible();
  await page.getByRole("button", { name: "グループトーク" }).click();
  await expect(dialog.getByText("昼の部", { exact: true })).toBeVisible();
  await expect(action("コスプレ撮影募集")).toHaveCount(0);
  await expect(action("撮影仲間募集")).toBeVisible();
  await expect(action("思い出写真")).toHaveCount(0);
  await action("閉じる").click();
  await page.getByRole("link", { name: "イベントを探す" }).click();
  await action("開催予定").click();
  const later = dialog.getByRole("article").filter({ hasText: "夜の部" });
  const interest = later.getByRole("button", { name: "行きたい" });
  await interest.click();
  await expect(interest).toHaveAttribute("aria-pressed", "true");
  await home();
  await page.getByRole("link", { name: "参加予定" }).click();
  await expect(action("参加予定")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("夜の部")).toBeVisible();
  await expect(dialog.getByText("昼の部")).toHaveCount(0);
  await action("予定を見る").click();
  await action("チケット確保").click();
  await expect(action("チケット確保")).toHaveAttribute("aria-pressed", "true");
  await action("‹ 参加予定").click();
  await expect(dialog.getByText("夜の部")).toBeVisible();
  await expect(interest).toHaveCount(0);
  await home();
  await expect(page.getByRole("link", { name: /次の現場.*夜の部/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /昼の部/ })).toHaveCount(0);
  await page.getByRole("link", { name: "新着トーク" }).click();
  await expect(action("新着トーク")).toHaveAttribute("aria-pressed", "true");
  await expect(dialog).toBeInViewport({ ratio: 0.98 });
  const posts = await page.request.get("/api/memos", { headers, params: { filter: `space == "${name}"` } });
  expect((await posts.json()).memos ?? []).toHaveLength(0);
});

test("follows a consenting fan and reads only their group posts on a Japanese phone", async ({ page, request }) => {
  const headers = await apiHeaders(page);
  const { name } = await (await page.request.post("/api/spaces", { headers, data: { title: "推し友の会" } })).json();
  const username = "friend-" + Date.now();
  const password = "Friend-test-only-234";
  const user = await page.request.post("/api/users", { headers, data: { username, password } });
  expect(user.ok()).toBe(true);
  const signin = await request.post("/api/auth/signin", { data: { passwordCredentials: { username, password } } });
  expect(signin.ok()).toBe(true);
  const peer = { authorization: "Bearer " + (await signin.json()).accessToken };
  const invite = await page.request.post("/api/" + name + "/invitations", {
    headers,
    data: { invitee: "users/" + username, role: "USER" },
  });
  expect(invite.ok()).toBe(true);
  const accept = await request.post("/api/" + (await invite.json()).name + ":accept", { headers: peer, data: {} });
  expect(accept.ok()).toBe(true);
  for (const auth of [headers, peer]) {
    const res = await request.post("/api/" + name + "/fanPlans", { headers: auth, data: { artist: "星野澪", choice: "FOLLOW" } });
    expect(res.ok()).toBe(true);
  }
  const card = await request.post("/api/" + name + "/fanCards", { headers: peer, data: { artists: ["星野澪"], allowFollow: true } });
  expect(card.ok()).toBe(true);
  for (const [actor, content] of [
    [peer, "ライブ楽しみ！"],
    [headers, "自分の投稿"],
  ] as const) {
    const res = await request.post("/api/memos", { headers: actor, data: { space: name, visibility: "SPACE", content } });
    expect(res.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await page.evaluate(() => localStorage.setItem("memos-locale", "ja"));
  await page.goto("/" + name);
  await page.getByRole("button", { name: "推し友", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const click = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  await click("推し名刺");
  await click("同じ推し");
  await click("フォロー · @" + username);
  await expect(dialog.getByRole("button", { name: "フォローを解除 · @" + username })).toBeEnabled();
  await click("新着");
  await expect(dialog.getByText("ライブ楽しみ！")).toBeVisible();
  await expect(dialog.getByText("自分の投稿")).toHaveCount(0);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await click("フォロー中");
  await click("フォローを解除 · @" + username);
  await expect(dialog.getByText("名刺から気になる推し友をフォローしてみましょう。")).toBeVisible();
});

test("posts a Space-only invitation, manages signups, then shares photos of a finished show", async ({ page }) => {
  const headers = await apiHeaders(page);
  const { name } = await (await page.request.post("/api/spaces", { headers, data: { title: "推し友テスト" } })).json();
  for (const days of [-2, 2]) {
    const start = Date.now() + days * 86400000;
    const res = await page.request.post(`/api/${name}/events`, {
      headers,
      data: {
        title: days < 0 ? "大阪公演" : "東京公演",
        timeZone: "Asia/Tokyo",
        location: "ホール",
        startTime: new Date(start).toISOString(),
        endTime: new Date(start + 3600000).toISOString(),
      },
    });
    expect(res.ok()).toBe(true);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => localStorage.setItem("memos-locale", "ja"));
  await page.goto("/" + name);
  const board = page.getByRole("button", { name: "推し友", exact: true });
  const dialog = page.getByRole("dialog");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  await board.click();
  await button("募集する").click();
  await expect(dialog.getByText("大阪公演")).toHaveCount(0);
  await dialog.getByText("東京公演").click();
  await button("保存").click();
  await expect(dialog.getByText("集合場所を入力してください。")).toBeVisible();
  await dialog.getByLabel("集合場所").fill("北口広場");
  await button("保存").click();
  await expect(dialog.getByText("北口広場")).toBeVisible();
  await expect(dialog.getByText("東京公演")).toBeVisible();
  await expect(dialog.getByText(/^#event\//)).toHaveCount(0);
  await expect(button("参加を申請")).toHaveCount(0);
  await page.reload();
  await board.click();
  await expect(dialog.getByText("北口広場")).toBeVisible();
  await expect(button("0人が参加")).toBeVisible();
  await button("募集を締め切る").click();
  await expect(button("参加する")).toHaveCount(0);
  await button("募集を再開").click();
  await expect(button("募集を締め切る")).toBeEnabled();
  const follow = await page.request.post(`/api/${name}/fanPlans`, { headers, data: { artist: "星野澪", choice: "FOLLOW" } });
  expect(follow.ok()).toBe(true);
  await button("推し名刺").click();
  await button("名刺をつくる").click();
  await button("星野澪").click();
  await dialog.getByLabel("ひとこと").fill("ライブが好き");
  const allowFollow = dialog.getByRole("switch", { name: "このグループでフォローを許可" });
  await expect(allowFollow).not.toBeChecked();
  await allowFollow.click();
  await button("グループに公開").click();
  await expect(dialog.getByText("ライブが好き")).toBeVisible();
  await button("名刺を編集").click();
  await expect(allowFollow).toBeChecked();
  await button("公開をやめる").click();
  await expect(button("名刺をつくる")).toBeVisible();
  await button("思い出写真").click();
  await button("写真をシェア").click();
  await dialog.getByText("大阪公演").click();
  await expect(button("同行者募集")).toHaveCount(0);
  await dialog.locator(".memo-editor-root[contenteditable=true]").fill("最高のライブ");
  await button("保存").click();
  await expect(dialog.getByRole("alert")).toContainText("写真を1枚以上");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 40;
    c.height = 30;
    return c.toDataURL().split(",")[1];
  });
  await dialog
    .locator('input[type=file][accept="image/*"][aria-label="写真を選ぶ"]')
    .setInputFiles({ name: "live.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await button("保存").click();
  await expect(button("写真をシェア")).toBeVisible();
  await expect(dialog.getByText("最高のライブ")).toBeVisible();
  await button("公演別アルバム").click();
  await expect(button("写真一覧へ")).toBeVisible();
  await expect(dialog.getByText("最高のライブ")).toBeVisible();
  await expect.poll(() => dialog.locator("img").count()).toBeGreaterThanOrEqual(2);
  const { memos } = await (await page.request.get("/api/memos", { headers, params: { filter: `space == "${name}"` } })).json();
  expect(memos).toHaveLength(2);
  expect(JSON.stringify(memos)).not.toContain("北口広場");
  expect(memos).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ visibility: "SPACE", space: name, content: expect.stringContaining("🔒") }),
      expect.objectContaining({
        visibility: "SPACE",
        space: name,
        content: expect.stringContaining("最高のライブ"),
        attachments: [expect.objectContaining({ type: "image/png" })],
      }),
    ]),
  );
});

test("discovers fan events, saves private plans and shares only an explicit photo meetup", async ({ page }) => {
  const headers = await apiHeaders(page);
  const space = await page.request.post("/api/spaces", { headers, data: { title: "Anime friends" } });
  const { name } = await space.json();
  const start = Date.now() + 45 * 86400000;
  const res = await page.request.post(`/api/${name}/events`, {
    headers,
    data: {
      title: "Summer Market",
      timeZone: "UTC",
      location: "West Hall",
      description: "[Fan event: convention]\nartists: Nova、Luna\n\nDay one",
      startTime: new Date(start).toISOString(),
      endTime: new Date(start + 3600000).toISOString(),
    },
  });
  expect(res.ok()).toBe(true);
  const { uid } = await res.json();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/${name}`);
  const dialog = page.getByRole("dialog");
  const button = (name: string) => dialog.getByRole("button", { name, exact: true });
  const discover = () => page.getByRole("button", { name: "Discover", exact: true }).click();
  await page.getByRole("link", { name: "Discover events" }).click();
  await button("Artists & circles").click();
  await button("Nova").click();
  await button("Follow").click();
  await expect(button("Unfollow")).toBeVisible();
  await button("Following").click();
  await button("View event").click();
  await button("Have tickets").click();
  await expect(button("Have tickets")).toHaveAttribute("aria-pressed", "true");
  const getPlans = async () => (await page.request.get(`/api/${name}/fanPlans`, { headers })).json();
  await expect.poll(getPlans).toMatchObject({ artists: ["Nova"], attendance: { [uid]: "TICKETED" } });
  await button("Group discussion").click();
  await button("Find companions").click();
  const editor = dialog.locator(".memo-editor-root[contenteditable=true]");
  await expect(dialog.getByLabel("Meeting place")).toBeVisible();
  await button("Photo meetup").click();
  await expect(editor).toContainText("souvenir photos");
  await dialog.getByLabel("Meeting place").fill("West Hall station gate");
  const messages = async () =>
    (await (await page.request.get("/api/memos", { headers, params: { filter: `space == "${name}"` } })).json()).memos ?? [];
  expect(await messages()).toHaveLength(0);
  await editor.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type("Photo meeting at West Hall");
  await button("Save").click();
  await expect
    .poll(messages)
    .toEqual([
      expect.objectContaining({ space: name, visibility: "SPACE", content: expect.stringContaining("Photo meeting at West Hall") }),
    ]);
  await page.goto(`/${name}/calendar`);
  await discover();
  await button("My plans").click();
  await expect(dialog.getByText("Summer Market")).toBeVisible();
  await button("Popular conventions").click();
  await expect(dialog.getByText("Summer Market")).toBeVisible();
  await button("Following").click();
  await expect(dialog.getByText("Summer Market")).toBeVisible();
  await button("View event").click();
  await button("Have tickets").click();
  await expect(button("Have tickets")).toHaveAttribute("aria-pressed", "false");
  await button("Nova").click();
  await button("Unfollow").click();
  await expect(button("Follow")).toBeVisible();
});

test("publishes a convention and keeps discussions in the chosen space", async ({ page, request }) => {
  const headers = await apiHeaders(page);
  const created = await page.request.post("/api/spaces", { headers, data: { title: "Convention crew" } });
  expect(created.ok()).toBe(true);
  const { name } = await created.json();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${name}`);
  await page.getByRole("link", { name: "New event" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Publish" })).toBeVisible();
  await page.goto(`/${name}/calendar/2027/02`);
  await page.getByRole("button", { name: "Featured events" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").fill("Comiket");
  await dialog.getByRole("button", { name: "Use as draft" }).first().click();
  await dialog.getByLabel("Group meeting time and place").fill("West entrance, 11:00");
  await dialog.getByRole("button", { name: "Publish" }).click();
  await expect(dialog.getByText("West entrance, 11:00")).toBeVisible();
  await dialog.getByRole("button", { name: "Group discussion" }).click();
  await dialog.locator(".memo-editor-root[contenteditable='true']").click();
  await page.keyboard.type("Looking for a photographer");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  const messages = async () => {
    const res = await page.request.get("/api/memos", { headers, params: { filter: `space == "${name}"` } });
    return (await res.json()).memos ?? [];
  };
  await expect
    .poll(messages)
    .toEqual([
      expect.objectContaining({ space: name, visibility: "SPACE", content: expect.stringContaining("Looking for a photographer") }),
    ]);
  await expect(dialog.locator("article", { hasText: "Looking for a photographer" })).toContainText("Comiket 109 · Day 1");
  const [post] = await messages();
  const outside = await request.get("/api/" + post.name);
  expect([401, 403, 404]).toContain(outside.status());
  await page.reload();
  await dialog.getByRole("button", { name: "Group discussion" }).click();
  await expect(dialog.locator("article", { hasText: "Looking for a photographer" })).toBeVisible();
});

test("subscribes in the space calendar and receives a change in the inbox", async ({ page }) => {
  const headers = await apiHeaders(page);
  const created = await page.request.post("/api/spaces", { headers, data: { title: "Exam reminders" } });
  expect(created.ok()).toBe(true);
  const { name } = await created.json();
  const start = new Date(Date.now() + 48 * 3600000);
  const date = [start.getFullYear(), start.getMonth() + 1, start.getDate()].join("/");
  const event = {
    title: "Exam timetable",
    location: "Lecture hall",
    startTime: start.toISOString(),
    endTime: new Date(start.getTime() + 3600000).toISOString(),
    timeZone: "UTC",
  };
  const published = await page.request.post(`/api/${name}/events`, { headers, data: event });
  expect(published.ok()).toBe(true);
  const { uid, version } = await published.json();
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/${name}/calendar/${date}`);
  const preview = page.getByRole("button", { name: /Exam timetable.*Lecture hall/ });
  await expect(preview).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await preview.click();
  await page.getByText("Set a personal reminder").click();
  await page.getByRole("button", { name: "1 hour", exact: true }).click();
  await page.getByRole("button", { name: "Save reminder" }).click();
  await expect(page.getByText("Remind me 60 min before")).toBeVisible();
  const changed = await page.request.post(`/api/${name}/events/${uid}:update`, {
    headers,
    data: { version, action: "EDIT", event: { ...event, title: "Revised exam" } },
  });
  expect(changed.ok()).toBe(true);
  await page.goto("/inbox");
  await expect(page.getByText("Revised exam")).toBeVisible();
  const inbox = page.getByRole("region", { name: "Fan updates" });
  await inbox.getByRole("button", { name: "Meetups", exact: true }).click();
  await expect(page.getByText("Revised exam")).toHaveCount(0);
  await inbox.getByRole("button", { name: "Events", exact: true }).click();
  await expect(page.getByText("Revised exam")).toBeVisible();
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect.poll(async () => (await (await page.request.get("/api/schedule/notices", { headers })).json()).notices[0].read).toBe(true);
  await page.getByRole("link", { name: /Revised exam/ }).click();
  await expect(page.getByRole("dialog").getByText("Revised exam")).toBeVisible();
});

test("changes the audience only for unshared memos and explains how to retry the others", async ({ page }) => {
  const headers = await apiHeaders(page);
  const space = await page.request.post("/api/spaces", { headers, data: { title: "Design" } });
  expect(space.ok()).toBe(true);
  const { name: spaceName } = await space.json();
  const createMemo = async (content: string) => {
    const response = await page.request.post("/api/memos", { headers, data: { content, space: spaceName, visibility: "PRIVATE" } });
    expect(response.ok()).toBe(true);
    return (await response.json()).name as string;
  };
  const shared = await createMemo("Design notes with link");
  const unshared = await createMemo("Design notes without link");
  const share = await page.request.post(`/api/${shared}/shares`, { headers, data: {} });
  expect(share.ok()).toBe(true);

  await page.reload();
  await page.locator("article", { hasText: "Design notes with link" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: /Select · Design notes without link/ }).click();
  await page.getByRole("button", { name: "More", exact: true }).last().click();
  await page.getByRole("menuitem", { name: "Change visibility" }).click();
  await page.getByRole("radio", { name: /Design/ }).click();
  let writes = 0;
  page.on("request", (request) => {
    if (request.url().endsWith(".MemoService/UpdateMemo")) writes++;
  });
  await page.getByRole("button", { name: "Update (2)" }).click();
  await expect(page.getByRole("button", { name: "1 selected" })).toBeVisible();
  await expect(page.getByText(/1 failed .*Revoke active share links/)).toBeVisible();
  expect(writes).toBe(2);
  const visibility = async (name: string) => (await (await page.request.get(`/api/${name}`, { headers })).json()).visibility;
  expect(await visibility(shared)).toBe("PRIVATE");
  expect(await visibility(unshared)).toBe("SPACE");
});

test("requires consent before indexing private memos, finds them by meaning and stops when disabled", async ({ page }) => {
  // Use fixed vectors so this checks semantic search without sending any text off the machine.
  const inputs: string[] = [];
  const provider = createServer(async (request, response) => {
    response.setHeader("Content-Type", "application/json");
    if (request.url === "/v1/models") {
      response.end(JSON.stringify({ object: "list", data: [{ id: "local-test", object: "model", owned_by: "local" }] }));
      return;
    }
    if (request.url !== "/v1/embeddings") {
      response.writeHead(404).end();
      return;
    }
    let body = "";
    for await (const chunk of request) body += chunk;
    const { input }: { input: string[] } = JSON.parse(body);
    inputs.push(...input);
    const data = input.map((text, index) => ({
      index,
      object: "embedding",
      embedding: /dentist|root canal/i.test(text) ? [1, 0] : [0, 1],
    }));
    response.end(JSON.stringify({ object: "list", model: "local-test", data, usage: { total_tokens: 1, prompt_tokens: 1 } }));
  });
  await new Promise<void>((resolve) => provider.listen(0, "127.0.0.1", resolve));
  try {
    const address = provider.address();
    if (!address || typeof address === "string") throw new Error("Missing local provider address");
    const headers = await apiHeaders(page);
    const content = "Root canal appointment";
    const memo = await page.request.post("/api/memos", { headers, data: { content, visibility: "PRIVATE" } });
    expect(memo.ok()).toBe(true);
    const endpoint = `http://127.0.0.1:${address.port}/v1`;
    const settings = await page.request.patch("/api/instance/settings/AI", {
      headers,
      data: { aiSetting: { providers: [{ id: "local", title: "Local", type: "OPENAI_COMPATIBLE", endpoint }] } },
    });
    expect(settings.ok()).toBe(true);
    const expectDisabled = async () => {
      const response = await page.request.get("/api/memos:semanticSearch", { headers, params: { query: "dentist" } });
      expect(response.status()).toBe(400);
      expect(await response.json()).toMatchObject({ code: Code.FailedPrecondition });
    };
    await page.goto("/setting#ai");
    const form = page.getByRole("form", { name: "AI search" });
    const select = form.getByRole("combobox", { name: "Provider" });
    const save = form.getByRole("button", { name: "Save" });
    await select.click();
    await page.getByRole("option", { name: /Local/ }).click();
    await form.getByRole("combobox", { name: "Model" }).fill("local-test");
    await page.keyboard.press("Tab");
    await save.click();
    const confirmation = page.getByRole("alertdialog");
    await expect(confirmation).toContainText("private memos included");
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expectDisabled();
    expect(inputs).toEqual([]);

    await save.click();
    await confirmation.getByRole("button", { name: "Turn on" }).click();
    await expect(form.getByRole("status")).toContainText(/[1-9]\d* memos? indexed/);
    expect(inputs).toContainEqual(expect.stringContaining(content));
    await page.goto("/");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("combobox").fill("dentist");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(page.getByText("1 memo about dentist")).toBeVisible();
    expect(inputs).toContain("dentist");
    await expect(page.locator("article", { hasText: content })).toBeVisible();

    await page.goto("/setting#ai");
    await select.click();
    await page.getByRole("option", { name: /None/ }).click();
    await save.click();
    await expect(form.getByRole("status")).toHaveCount(0);
    await expectDisabled();
  } finally {
    provider.close();
  }
});
