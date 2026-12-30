import type { MediaType } from '../src/shared/types';

export const META_API_VERSION = 'v20.0';

export function isMetaCloudConfigured(): boolean {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_ID?.trim();
  return Boolean(token && phoneId);
}

export async function sendViaMetaCloudApi(params: {
  phone: string;
  message: string;
  mediaPath?: string;
  mediaType?: MediaType;
}): Promise<{ messageId: string; provider: 'meta_cloud_api' }> {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_ID?.trim();

  if (!token || !phoneId) {
    throw new Error(
      'Meta Cloud API credentials (WHATSAPP_TOKEN and WHATSAPP_PHONE_ID) are not configured in .env.'
    );
  }

  // Meta Graph API expects digits without leading +
  const recipientDigits = params.phone.replace(/\D/g, '');
  const endpoint = `https://graph.facebook.com/${META_API_VERSION}/${encodeURIComponent(phoneId)}/messages`;

  const isHttpMedia = Boolean(
    params.mediaPath && (params.mediaPath.startsWith('https://') || params.mediaPath.startsWith('http://'))
  );

  let payload: Record<string, unknown>;

  if (isHttpMedia && params.mediaType === 'image') {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientDigits,
      type: 'image',
      image: { link: params.mediaPath, caption: params.message },
    };
  } else if (isHttpMedia && params.mediaType === 'pdf') {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientDigits,
      type: 'document',
      document: { link: params.mediaPath, caption: params.message },
    };
  } else if (isHttpMedia && params.mediaType === 'video') {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientDigits,
      type: 'video',
      video: { link: params.mediaPath, caption: params.message },
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientDigits,
      type: 'text',
      text: { preview_url: false, body: params.message },
    };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    messages?: { id: string }[];
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(data.error?.message || `Meta Graph API returned HTTP ${res.status}`);
  }

  return {
    messageId: data.messages?.[0]?.id ?? `meta_${Date.now()}`,
    provider: 'meta_cloud_api',
  };
}
