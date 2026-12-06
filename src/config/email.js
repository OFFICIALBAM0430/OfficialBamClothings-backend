const sendTransactionalEmail = async ({ to, toName, subject, htmlContent, textContent, tags = [], attachment = [] }) => {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME || 'OfficialBamClothings';

  if (!apiKey || !senderEmail) {
    throw new Error('Brevo is not configured. Set BREVO_API_KEY and BREVO_SENDER_EMAIL.');
  }

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: to, ...(toName ? { name: toName } : {}) }],
      subject,
      htmlContent,
      textContent,
      tags,
      ...(attachment.length ? { attachment } : {})
    }),
    signal: AbortSignal.timeout(15000)
  });

  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error('Brevo could not send the transactional email.');
    error.statusCode = 502;
    error.providerStatus = response.status;
    error.providerMessage = result.message || result.code || 'Unknown Brevo error';
    throw error;
  }

  return { messageId: result.messageId };
};

const escapeHtml = (value = '') => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

module.exports = { sendTransactionalEmail, escapeHtml };
