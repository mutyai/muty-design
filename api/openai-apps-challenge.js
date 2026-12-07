export function GET() {
  const token = process.env.MUTY_OPENAI_DOMAIN_CHALLENGE?.trim();
  if (!token || /\s/.test(token)) return new Response(null, { status: 404 });
  return new Response(token, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
