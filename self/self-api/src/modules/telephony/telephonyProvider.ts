export interface IvrCallParams {
  toPhone: string;
  riderName: string;
  candidateId: string;
  webhookUrl: string;
}

export interface IvrCallResult {
  callSid: string;
  providerStatus: 'RINGING' | 'UNREACHABLE' | 'NO_ANSWER' | 'CANCELLED_BY_RIDER';
}

export interface SmsAlertParams {
  toPhone: string;
  message: string;
}

export interface TelephonyProvider {
  readonly name: string;
  placeCrashCheckInCall(params: IvrCallParams): Promise<IvrCallResult>;
  sendEmergencySms(params: SmsAlertParams): Promise<{ messageId: string; accepted: boolean }>;
}

/**
 * Deterministic test & local-dev telephony provider that records every IVR call
 * and SMS alert in memory so integration tests can inspect them and simulate
 * carrier outcomes (e.g. UNREACHABLE for Path B phone-shatter or DTMF-1 cancel).
 */
export class MockTelephonyProvider implements TelephonyProvider {
  readonly name = 'mock';
  public readonly calls: Array<IvrCallParams & IvrCallResult> = [];
  public readonly smsMessages: Array<SmsAlertParams & { messageId: string }> = [];
  private nextCallOutcome: IvrCallResult['providerStatus'] = 'RINGING';

  setNextCallOutcome(status: IvrCallResult['providerStatus']): void {
    this.nextCallOutcome = status;
  }

  reset(): void {
    this.calls.length = 0;
    this.smsMessages.length = 0;
    this.nextCallOutcome = 'RINGING';
  }

  async placeCrashCheckInCall(params: IvrCallParams): Promise<IvrCallResult> {
    const callSid = `mock-call-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const result: IvrCallResult = {
      callSid,
      providerStatus: this.nextCallOutcome,
    };
    this.calls.push({ ...params, ...result });
    return result;
  }

  async sendEmergencySms(params: SmsAlertParams): Promise<{ messageId: string; accepted: boolean }> {
    const messageId = `mock-sms-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.smsMessages.push({ ...params, messageId });
    return { messageId, accepted: true };
  }
}

/**
 * Production adapter for Twilio / Exotel programmable voice + SMS.
 * Falls back to throwing a clear config error if credentials are missing.
 */
export class TwilioExotelProvider implements TelephonyProvider {
  readonly name: string;

  constructor(
    private readonly config: {
      provider: 'twilio' | 'exotel';
      accountSid?: string;
      authToken?: string;
      fromNumber?: string;
    }
  ) {
    this.name = config.provider;
  }

  async placeCrashCheckInCall(params: IvrCallParams): Promise<IvrCallResult> {
    if (!this.config.accountSid || !this.config.authToken || !this.config.fromNumber) {
      throw new Error(
        `${this.config.provider.toUpperCase()} credentials missing (TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN / TWILIO_FROM_NUMBER)`
      );
    }

    const endpoint =
      this.config.provider === 'twilio'
        ? `https://api.twilio.com/2010-04-01/Accounts/${this.config.accountSid}/Calls.json`
        : `https://api.exotel.com/v1/Accounts/${this.config.accountSid}/Calls/connect.json`;

    const auth = Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64');
    const body = new URLSearchParams({
      To: params.toPhone,
      From: this.config.fromNumber,
      StatusCallback: params.webhookUrl,
      Url: params.webhookUrl,
    });

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!resp.ok) {
      return {
        callSid: `failed-${Date.now()}`,
        providerStatus: 'UNREACHABLE',
      };
    }

    const data = (await resp.json()) as { sid?: string };
    return {
      callSid: data.sid ?? `call-${Date.now()}`,
      providerStatus: 'RINGING',
    };
  }

  async sendEmergencySms(params: SmsAlertParams): Promise<{ messageId: string; accepted: boolean }> {
    if (!this.config.accountSid || !this.config.authToken || !this.config.fromNumber) {
      throw new Error(`${this.config.provider.toUpperCase()} credentials missing for SMS`);
    }

    const endpoint =
      this.config.provider === 'twilio'
        ? `https://api.twilio.com/2010-04-01/Accounts/${this.config.accountSid}/Messages.json`
        : `https://api.exotel.com/v1/Accounts/${this.config.accountSid}/Sms/send.json`;

    const auth = Buffer.from(`${this.config.accountSid}:${this.config.authToken}`).toString('base64');
    const body = new URLSearchParams({
      To: params.toPhone,
      From: this.config.fromNumber,
      Body: params.message,
    });

    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });

    if (!resp.ok) {
      return { messageId: `failed-sms-${Date.now()}`, accepted: false };
    }

    const data = (await resp.json()) as { sid?: string };
    return { messageId: data.sid ?? `sms-${Date.now()}`, accepted: true };
  }
}
