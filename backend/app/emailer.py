"""Sends the sign-in code. Free Render services block SMTP ports, so brevo / resend use HTTPS (port 443)."""
import logging, smtplib
from email.message import EmailMessage
from email.utils import parseaddr
import httpx
from .config import EMAIL_PROVIDER, EMAIL_FROM, EMAIL_API_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD

log = logging.getLogger("uvicorn.error")

def send_email(to: str, subject: str, text: str) -> None:
    p = EMAIL_PROVIDER
    name, addr = parseaddr(EMAIL_FROM)
    if p == "console":   # local testing only: anyone who can read the server log can see the code
        log.warning("EMAIL (console mode, not sent) to=%s | %s\n%s", to, subject, text); return
    if p == "brevo":
        r = httpx.post("https://api.brevo.com/v3/smtp/email", headers={"api-key": EMAIL_API_KEY},
                       json={"sender": {"email": addr, "name": name or "Tesky"}, "to": [{"email": to}], "subject": subject, "textContent": text}, timeout=15)
    elif p == "resend":
        r = httpx.post("https://api.resend.com/emails", headers={"Authorization": f"Bearer {EMAIL_API_KEY}"},
                       json={"from": EMAIL_FROM, "to": [to], "subject": subject, "text": text}, timeout=15)
    elif p == "smtp":
        msg = EmailMessage(); msg["From"], msg["To"], msg["Subject"] = EMAIL_FROM, to, subject; msg.set_content(text)
        with (smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, timeout=15) if SMTP_PORT == 465 else smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15)) as s:
            if SMTP_PORT != 465: s.starttls()
            if SMTP_USER: s.login(SMTP_USER, SMTP_PASSWORD)
            s.send_message(msg)
        return
    else:
        raise RuntimeError(f"Unknown EMAIL_PROVIDER '{p}'")
    r.raise_for_status()