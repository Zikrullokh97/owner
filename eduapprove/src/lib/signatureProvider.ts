/**
 * EduApprove — Pluggable Electronic Approval & Digital Signature Architecture (Section 16)
 *
 * - First release uses `InternalApprovalProvider`: records approver full name, position,
 *   document ID, exact version, file SHA-256 hash, timestamp, and unique approval identifier.
 *   Explicitly labeled as Internal School Electronic Approval (NOT state-recognized ERI/ЭЦП).
 * - Future adapter `OfficialDigitalSignatureProvider`: ready for Kyrgyz Republic state PKI
 *   (Infocom / Tunduk Cloud ERI / Rutoken) once official certificates & legal API credentials are configured.
 */

export interface SignaturePayload {
  documentId: string;
  docNumber: string;
  versionNumber: number;
  fileSha256Hash: string;
  approverId: string;
  approverFullName: string;
  approverPosition: string;
  schoolCode: string;
}

export interface SignatureResult {
  providerType: 'INTERNAL_APPROVAL' | 'OFFICIAL_DIGITAL_SIGNATURE';
  approvalIdentifier: string;
  verificationToken: string;
  fileSha256Hash: string;
  signedAtIso: string;
  legalDisclaimer: {
    kg: string;
    ru: string;
    uz: string;
  };
}

export interface SignatureProvider {
  readonly providerName: string;
  readonly isOfficialStateEri: boolean;
  isConfigured(): boolean;
  signApproval(payload: SignaturePayload): Promise<SignatureResult>;
}

export class InternalApprovalProvider implements SignatureProvider {
  readonly providerName = 'EduApprove Internal Electronic Approval';
  readonly isOfficialStateEri = false;

  isConfigured(): boolean {
    return true;
  }

  async signApproval(payload: SignaturePayload): Promise<SignatureResult> {
    const randHex = Array.from({ length: 8 }, () => Math.floor(Math.random() * 16).toString(16))
      .join('')
      .toUpperCase();
    const tokenRand = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
    return {
      providerType: 'INTERNAL_APPROVAL',
      approvalIdentifier: `APR-2026-${randHex}`,
      verificationToken: `vrf_2026_${tokenRand}`,
      fileSha256Hash: payload.fileSha256Hash,
      signedAtIso: new Date().toISOString(),
      legalDisclaimer: {
        kg: 'Ички мектептик электрондук бекитүү (Мамлекеттик расмий ЭСК/ЭЦП болуп эсептелбейт)',
        ru: 'Внутреннее школьное электронное утверждение (Не является государственной официальной ЭЦП)',
        uz: 'Ichki maktab elektron tasdiqlashi (Davlat tomonidan tan olingan rasmiy ERI hisoblanmaydi)'
      }
    };
  }
}

export class OfficialDigitalSignatureProvider implements SignatureProvider {
  readonly providerName = 'Kyrgyz Republic Official State ERI / ЭСК Adapter';
  readonly isOfficialStateEri = true;

  isConfigured(): boolean {
    // Only enabled when official PKI API URL and certificates are provided in environment variables
    return Boolean(process.env.OFFICIAL_ERI_API_URL && process.env.OFFICIAL_ERI_CLIENT_CERT);
  }

  async signApproval(): Promise<SignatureResult> {
    throw new Error(
      'OfficialDigitalSignatureProvider is not activated: requires official state PKI certificates and API credentials.'
    );
  }
}
