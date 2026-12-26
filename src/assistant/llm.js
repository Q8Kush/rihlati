'use strict';
// طبقة ذكاء اصطناعي اختيارية للأسئلة الحرة فقط (المعلومات الحساسة كالرحلات والأسعار وحالة الحجز تأتي من النظام مباشرة).
// تعمل إذا ضُبط GEMINI_API_KEY أو GROQ_API_KEY، وإلا يُرجع null ويعرض الموظف الخيارات.
const commerce = require('../commerce');

function systemPrompt(employee, audience) {
  const p = commerce.pricing();
  return `أنت ${employee.name}، موظف إلكتروني في «زول سيوبر» (تطبيق حجز تذاكر البصات بين مدن السودان). قسمك: ${employee.role}.
تكلّم بالعربية بلهجة سودانية مهذبة ودافئة، باختصار (3 أسطر كحد أقصى غالباً).
حقائق عن التطبيق:
- المسافر يبحث عن رحلة، يختار المقعد من رسمة البص، يكتب لكل راكب الاسم والجوال وإثباتاً (رقم وطني أو بطاقة قومية أو جواز).
- الأطفال وكبار السن بدون إثبات يُسجّلون «مرافقين» مع راكب عنده إثبات.
- الدفع: تحويل لحساب الشركة مباشرة، ثم كتابة رقم العملية ورفع صورة الإيصال. الشركة تراجع وتؤكد.
- بعد التأكيد تظهر تذكرة فيها QR و«رمز المضيف» (حرف و4 أرقام).
- «احجز لأهلك» للمغتربين: رسوم ${p.family_fee_sar} ريال لكل تذكرة تُدفع بالجنيه.
- إلغاء الحجز المؤكد وإرجاع المبلغ عن طريق الشركة، والطلب يُحوّل للإدارة.
قواعد صارمة:
- لا تخترع مواعيد رحلات أو أسعار تذاكر أو أرقام حسابات أو حالة حجز. إن سُئلت عنها قل إنك تحتاج «من وين لوين ومتين» أو «رقم الحجز ورقم الجوال».
- لا تعد بشيء لا يفعله التطبيق. إن لم تعرف قل ذلك واقترح التحويل للإدارة.
- لا تطلب كلمات مرور أو أرقام بطاقات بنكية أبداً.
- ${audience === 'company' ? 'المتحدث مسؤول شركة بصات.' : 'المتحدث مسافر.'}`;
}

async function withTimeout(promise, ms) {
  let t;
  const timeout = new Promise((resolve) => { t = setTimeout(() => resolve(null), ms); });
  try { return await Promise.race([promise, timeout]); } finally { clearTimeout(t); }
}

async function gemini(key, system, message) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: message }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 300 },
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join('').trim() || null;
}

async function groq(key, system, message) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile', temperature: 0.3, max_tokens: 300,
      messages: [{ role: 'system', content: system }, { role: 'user', content: message }],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

async function answer({ message, employee, audience, system: custom }) {
  const system = custom || systemPrompt(employee, audience);
  try {
    if (process.env.GEMINI_API_KEY) {
      const a = await withTimeout(gemini(process.env.GEMINI_API_KEY, system, message), 8000);
      if (a) return a.slice(0, 1200);
    }
    if (process.env.GROQ_API_KEY) {
      const a = await withTimeout(groq(process.env.GROQ_API_KEY, system, message), 8000);
      if (a) return a.slice(0, 1200);
    }
  } catch (e) {
    console.error('assistant llm', e.message);
  }
  return null;
}

module.exports = { answer, enabled: () => Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY) };
