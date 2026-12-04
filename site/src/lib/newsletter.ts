const newsletterSubscribeUrl = import.meta.env.VITE_NEWSLETTER_SUBSCRIBE_URL?.trim() ?? "";

const newsletterListUuids =
  import.meta.env.VITE_NEWSLETTER_LIST_UUIDS?.split(",")
    .map((value) => value.trim())
    .filter(Boolean) ?? [];

export const newsletterRequiresConfirmation =
  import.meta.env.VITE_NEWSLETTER_CONFIRMATION_REQUIRED === "true";

export const newsletterSubscribeAction = newsletterSubscribeUrl;
export const configuredNewsletterListUuids = newsletterListUuids;
export const isNewsletterConfigured =
  newsletterSubscribeUrl.length > 0 && newsletterListUuids.length > 0;

export class NewsletterConfigurationError extends Error {
  constructor() {
    super("Newsletter signup is not configured.");
    this.name = "NewsletterConfigurationError";
  }
}

export class NewsletterVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NewsletterVerificationError";
  }
}

type ListmonkSubscribeResponse = {
  code?: string;
  data?: boolean;
  message?: string;
};

async function parseSubscribeResponse(
  response: Response,
): Promise<ListmonkSubscribeResponse | null> {
  try {
    return (await response.json()) as ListmonkSubscribeResponse;
  } catch {
    return null;
  }
}

type NewsletterSubscribeOptions = {
  turnstileToken?: string;
};

export async function subscribeToNewsletter(
  email: string,
  options: NewsletterSubscribeOptions = {},
) {
  if (!isNewsletterConfigured) {
    throw new NewsletterConfigurationError();
  }

  const response = await fetch(newsletterSubscribeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email,
      list_uuids: newsletterListUuids,
      ...(options.turnstileToken ? { turnstile_token: options.turnstileToken } : {}),
    }),
  });

  const payload = await parseSubscribeResponse(response);

  if (payload?.code === "turnstile_failed") {
    throw new NewsletterVerificationError(
      payload.message ?? "Newsletter signup verification failed.",
    );
  }
  if (!response.ok || payload?.data === false) {
    throw new Error(payload?.message ?? "Newsletter signup failed.");
  }
}

/** @deprecated Use `newsletterRequiresConfirmation` */
export const confirmationRequired = newsletterRequiresConfirmation;

/** @deprecated Use `NewsletterConfigurationError` */
export class NewsletterUnavailableError extends NewsletterConfigurationError {}
