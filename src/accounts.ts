/**
 * Everything 2.0 knows about people comes through this module. Until 1.0 retires, it asks 1.0's
 * private accounts API: api/buwana2_accounts.php in the Buwana 1.0 repository.
 */
export type Account = {
  buwanaId: number;
  openId: string | null;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  emoji: string | null;
  colorMode: string | null;
  createdAt: string | null;
  role: string | null;
  geaStatus: string | null;
  profilePic: string | null;
  birthDate: string | null;
  timeZone: string | null;
  brikcoinBalance: string | null;
  connectedAppIds: string | null;
  language: string | null;
  country: string | null;
  continent: string | null;
  communityId: number | null;
  community: string | null;
  locationFull: string | null;
  locationWatershed: string | null;
  watershedId: number | null;
  watershed: string | null;
};

export type Accounts = {
  findBySubject(subject: string): Promise<Account | undefined>;
  /** Returns nothing for a wrong password, an unknown person or too many tries. */
  logIn(credential: string, password: string): Promise<Account | undefined>;
};

/** The permanent ID apps know a person by. It must be exactly what 1.0 sends. */
export function subjectOf(account: Pick<Account, "buwanaId" | "openId">): string {
  return account.openId || `buwana_${account.buwanaId}`;
}

export type AccountsApi = { url: string; key: string };

const TIMEOUT = 10_000;

export function createAccounts(api: AccountsApi): Accounts {
  // Errors here end up in the log, so they must never quote the request or the reply.
  async function ask(question: Record<string, string>): Promise<Account | undefined> {
    let status: number;
    let body: string;
    try {
      const response = await fetch(api.url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-buwana-key": api.key },
        body: JSON.stringify(question),
        // Never pass the key or a password on to another address.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT),
      });
      status = response.status;
      body = await response.text();
    } catch (error) {
      const { name, cause } = error as { name: string; cause?: { code?: string } };
      throw new Error(`Can't reach 1.0's accounts: ${cause?.code ?? name}`);
    }
    if (status !== 200) throw new Error(`1.0's accounts API replied with status ${status}`);

    const account = readAccount(body);
    if (account === undefined) throw new Error("1.0's accounts API sent an unexpected reply");
    return account ?? undefined;
  }

  return {
    async findBySubject(subject) {
      const account = await ask({ action: "find", subject });
      return account && subjectOf(account) === subject ? account : undefined;
    },
    logIn: (credential, password) => ask({ action: "log_in", credential, password }),
  };
}

/** Null means nobody. Undefined means the reply can't be trusted. */
function readAccount(body: string): Account | null | undefined {
  try {
    const { account } = JSON.parse(body) as { account?: Account | null };
    return account === null || Number.isInteger(account?.buwanaId) ? account : undefined;
  } catch {
    return undefined;
  }
}
