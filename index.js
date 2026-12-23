import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import OpenAI from "openai";
import { createClient } from "@supabase/supabase-js";

const app = express();
const port = Number(process.env.PORT || 10000);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distPath = path.resolve(__dirname, "../dist");

const required = [
  "SUPABASE_URL",
  "SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "OPENAI_API_KEY"
];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) {
  console.error(`Missing required environment variables: ${missing.join(", ")}`);
  process.exit(1);
}

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const supabaseAuth = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } }
);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

async function requireUser(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return res.status(401).json({ error: "Please sign in to continue." });
    const { data, error } = await supabaseAuth.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ error: "Your session expired. Please sign in again." });
    req.user = data.user;
    next();
  } catch (error) {
    console.error("Auth verification error:", error.message);
    return res.status(401).json({ error: "Could not verify your session." });
  }
}

function cleanMessage(message) {
  return {
    role: message.role,
    content: String(message.content || ""),
    ...(message.imagePath ? { imagePath: message.imagePath } : {})
  };
}

async function withImageUrls(conversation) {
  const messages = (conversation.messages || []).map(cleanMessage);
  const paths = messages.map(m => m.imagePath).filter(Boolean);
  const urlMap = new Map();
  if (paths.length) {
    const uniquePaths = [...new Set(paths)];
    const { data, error } = await supabaseAdmin.storage
      .from("orbit-images")
      .createSignedUrls(uniquePaths, 60 * 60);
    if (error) console.error("Could not sign image URLs:", error.message);
    for (const item of data || []) {
      if (item.path && item.signedUrl) urlMap.set(item.path, item.signedUrl);
    }
  }
  return {
    id: conversation.id,
    title: conversation.title,
    updatedAt: conversation.updated_at,
    messages: messages.map(({ imagePath, ...message }) => ({
      ...message,
      ...(imagePath && urlMap.has(imagePath) ? { imageUrl: urlMap.get(imagePath) } : {})
    }))
  };
}

function validText(value) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 12000;
}

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "orbit-api" }));

app.get("/api/conversations", requireUser, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from("conversations")
    .select("id,title,messages,updated_at")
    .eq("user_id", req.user.id)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error("Conversation list error:", error.message);
    return res.status(500).json({ error: "Could not load your conversations." });
  }
  try {
    const conversations = await Promise.all((data || []).map(withImageUrls));
    return res.json({ conversations });
  } catch (error) {
    console.error("Conversation image URL error:", error.message);
    return res.status(500).json({ error: "Could not load conversation previews." });
  }
});

app.post("/api/conversations", requireUser, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from("conversations")
    .insert({ user_id: req.user.id, title: "New conversation", messages: [] })
    .select("id,title,messages,updated_at")
    .single();
  if (error) {
    console.error("Conversation create error:", error.message);
    return res.status(500).json({ error: "Could not create a conversation." });
  }
  return res.status(201).json({ conversation: await withImageUrls(data) });
});

app.post("/api/chat", requireUser, async (req, res) => {
  const { conversationId, message } = req.body || {};
  if (!conversationId || !validText(message)) {
    return res.status(400).json({ error: "Enter a message before sending." });
  }
  const { data: saved, error: readError } = await supabaseAdmin
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("user_id", req.user.id)
    .maybeSingle();
  if (readError || !saved) return res.status(404).json({ error: "Conversation not found." });

  const previous = Array.isArray(saved.messages) ? saved.messages : [];
  const userMessage = { role: "user", content: message.trim() };
  try {
    const completion = await openai.chat.completions.create({
      model: process.env.OPENAI_CHAT_MODEL || "gpt-4.1-mini",
      messages: [
        {
          role: "system",
          content: "You are Orbit, a clear, thoughtful and helpful AI assistant. Answer accurately, explain uncertainty, and use readable structure. Keep answers concise unless the user asks for detail."
        },
        ...previous
          .filter(item => item && ["user", "assistant"].includes(item.role) && typeof item.content === "string")
          .slice(-24)
          .map(item => ({ role: item.role, content: item.content })),
        userMessage
      ],
      max_tokens: 1800
    });
    const answer = completion.choices?.[0]?.message?.content?.trim() ||
      "I couldn't form an answer just now. Please try again.";
    const messages = [...previous, userMessage, { role: "assistant", content: answer }];
    const title = previous.length === 0 ? message.trim().slice(0, 42) : saved.title;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("conversations")
      .update({ title, messages, updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("user_id", req.user.id)
      .select("id,title,messages,updated_at")
      .single();
    if (updateError) throw updateError;
    return res.json({ conversation: await withImageUrls(updated) });
  } catch (error) {
    console.error("Orbit chat error:", error.status || "", error.message);
    const status = error.status === 429 ? 429 : 502;
    return res.status(status).json({
      error: error.status === 429
        ? "AI usage is temporarily rate-limited. Please wait and try again."
        : "Orbit couldn't answer right now. Please try again shortly."
    });
  }
});

app.post("/api/images", requireUser, async (req, res) => {
  const { conversationId, prompt } = req.body || {};
  if (!conversationId || !validText(prompt)) {
    return res.status(400).json({ error: "Describe the image you want to create." });
  }
  const { data: saved, error: readError } = await supabaseAdmin
    .from("conversations")
    .select("*")
    .eq("id", conversationId)
    .eq("user_id", req.user.id)
    .maybeSingle();
  if (readError || !saved) return res.status(404).json({ error: "Conversation not found." });

  try {
    const generated = await openai.images.generate({
      model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1",
      prompt: prompt.trim(),
      size: "1024x1024"
    });
    const b64 = generated.data?.[0]?.b64_json;
    if (!b64) throw new Error("Image provider returned no image data.");

    const imageBuffer = Buffer.from(b64, "base64");
    const imagePath = `${req.user.id}/${conversationId}/${Date.now()}.png`;
    const { error: uploadError } = await supabaseAdmin.storage
      .from("orbit-images")
      .upload(imagePath, imageBuffer, {
        contentType: "image/png",
        upsert: false,
        cacheControl: "3600"
      });
    if (uploadError) throw uploadError;

    const previous = Array.isArray(saved.messages) ? saved.messages : [];
    const messages = [
      ...previous,
      { role: "user", content: prompt.trim() },
      { role: "assistant", content: "Image created from your prompt.", imagePath }
    ];
    const title = previous.length === 0 ? prompt.trim().slice(0, 42) : saved.title;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("conversations")
      .update({ title, messages, updated_at: new Date().toISOString() })
      .eq("id", conversationId)
      .eq("user_id", req.user.id)
      .select("id,title,messages,updated_at")
      .single();
    if (updateError) throw updateError;
    return res.json({ conversation: await withImageUrls(updated) });
  } catch (error) {
    console.error("Orbit image error:", error.status || "", error.message);
    const status = error.status === 429 ? 429 : (error.status === 400 ? 400 : 502);
    return res.status(status).json({
      error: error.status === 429
        ? "Image generation is rate-limited. Please wait and try again."
        : error.status === 400
          ? "That image request could not be processed. Try rewording it."
          : "Orbit's image service is temporarily unavailable. Check your API billing and try again."
    });
  }
});

app.delete("/api/conversations/:id", requireUser, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from("conversations")
    .delete()
    .eq("id", req.params.id)
    .eq("user_id", req.user.id)
    .select("id");
  if (error) {
    console.error("Conversation delete error:", error.message);
    return res.status(500).json({ error: "Could not delete this conversation." });
  }
  if (!data?.length) return res.status(404).json({ error: "Conversation not found." });
  return res.json({ deleted: true });
});

// Serve the production React build and support client-side routes.
app.use(express.static(distPath, { index: false, maxAge: "1h" }));
app.get("*", (_req, res) => res.sendFile(path.join(distPath, "index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`Orbit server listening on ${port}`);
});
