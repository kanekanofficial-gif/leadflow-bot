import "dotenv/config";
import { Bot, InlineKeyboard } from "grammy";
import { createLead, listLeads, migrate, pool, updateLeadStatus, LeadStatus } from "./db";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is required");

const adminIds = new Set((process.env.ADMIN_IDS ?? "")
  .split(",").map(value => value.trim()).filter(Boolean));

const bot = new Bot(token);
const pendingLead = new Set<number>();

function isAdmin(userId: number): boolean {
  return adminIds.has(String(userId));
}

function statusKeyboard(id: number): InlineKeyboard {
  return new InlineKeyboard()
    .text("В работе", `lead:${id}:in_progress`)
    .text("Квалифицирован", `lead:${id}:qualified`)
    .row()
    .text("Успешно", `lead:${id}:won`)
    .text("Закрыть", `lead:${id}:lost`);
}

bot.command("start", async ctx => {
  await ctx.reply(
    "Leadflow — CRM для входящих заявок.\n\n" +
    (isAdmin(ctx.from.id)
      ? "Команды администратора:\n/new — создать заявку\n/leads — последние заявки"
      : "Отправьте /new, чтобы создать заявку.")
  );
});

bot.command("new", async ctx => {
  if (!ctx.from) return;
  pendingLead.add(ctx.from.id);
  await ctx.reply("Отправьте одним сообщением заголовок и описание заявки. Первую строку использую как заголовок.");
});

bot.command("leads", async ctx => {
  if (!ctx.from || !isAdmin(ctx.from.id)) {
    await ctx.reply("Эта команда доступна только команде CRM.");
    return;
  }
  const leads = await listLeads(15);
  if (!leads.length) return void await ctx.reply("Заявок пока нет.");
  for (const lead of leads) {
    await ctx.reply(
      `#${lead.id} · ${lead.title}\nСтатус: ${lead.status}\n${lead.details.slice(0, 700)}`,
      { reply_markup: statusKeyboard(lead.id) }
    );
  }
});

bot.callbackQuery(/^lead:(\d+):(new|in_progress|qualified|won|lost)$/, async ctx => {
  if (!ctx.from || !isAdmin(ctx.from.id)) {
    await ctx.answerCallbackQuery({ text: "Недостаточно прав", show_alert: true });
    return;
  }
  const match = ctx.match;
  const id = Number(match[1]);
  const status = match[2] as LeadStatus;
  try {
    await updateLeadStatus(id, status, String(ctx.from.id));
    await ctx.answerCallbackQuery({ text: "Статус обновлён" });
    await ctx.editMessageReplyMarkup({ reply_markup: statusKeyboard(id) });
  } catch {
    await ctx.answerCallbackQuery({ text: "Не удалось обновить заявку", show_alert: true });
  }
});

bot.on("message:text", async ctx => {
  const userId = ctx.from.id;
  if (!pendingLead.has(userId) || ctx.message.text.startsWith("/")) return;
  pendingLead.delete(userId);
  const [firstLine, ...rest] = ctx.message.text.split("\n");
  const title = firstLine.trim().slice(0, 160) || "Новая заявка";
  const details = rest.join("\n").trim() || firstLine.trim();
  try {
    const lead = await createLead({
      title, details, userId: String(userId), username: ctx.from.username
    });
    await ctx.reply(`Заявка #${lead.id} создана. Спасибо!`);
    const admins = [...adminIds];
    for (const adminId of admins) {
      try {
        await bot.api.sendMessage(
          Number(adminId),
          `Новая заявка #${lead.id}\n${lead.title}\nОт: @${ctx.from.username ?? userId}\n\n${lead.details.slice(0, 2500)}`,
          { reply_markup: statusKeyboard(lead.id) }
        );
      } catch (error) {
        console.error("Could not notify admin", adminId, error);
      }
    }
  } catch (error) {
    console.error("Lead creation failed", error);
    await ctx.reply("Не удалось сохранить заявку. Попробуйте позже.");
  }
});

bot.catch(error => console.error("Telegram update failed", error));

async function main(): Promise<void> {
  await migrate();
  await bot.start({
    onStart: info => console.log(`Leadflow @${info.username} is running`)
  });
}

process.once("SIGINT", () => { bot.stop(); void pool.end(); });
process.once("SIGTERM", () => { bot.stop(); void pool.end(); });

main().catch(error => {
  console.error("Startup failed", error);
  process.exit(1);
});