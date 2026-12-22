/**
 * White-label partners (the user, 2026-12-21): resellers who sell Acheva to
 * universities under their own brand. These are the shapes of the API's
 * `/partners/admin…` answers (`acheva-nestjs/src/partners/`).
 */

export type PartnerStatus = 'SETUP' | 'LIVE' | 'SUSPENDED';

/** Which app an address serves. */
export type PartnerApp = 'STUDENT' | 'STAFF' | 'MANAGEMENT' | 'PARTNER' | 'VERIFY';

export type AuditActorKind = 'PARTNER' | 'ACHEVA';

export type TeamChange = 'DEACTIVATE' | 'REACTIVATE' | 'GRANT_OWNER' | 'REVOKE_OWNER';

/** What Acheva lets a partner offer, and what it may not switch off. */
export interface IFeatureCeiling {
  readonly allowed: readonly string[];
  readonly required: readonly string[];
}

export interface IPartnerDomain {
  readonly app: PartnerApp;
  readonly host: string;
  readonly verified: boolean;
  readonly verifiedAt: string | null;
}

export interface IPartnerSummary {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
  readonly status: PartnerStatus;
  /** Acheva's own partner: every university not given to another. */
  readonly isDefault: boolean;
  readonly serialPrefix: string;
  readonly brandName: string;
  readonly primary: string;
  readonly teamEmailDomains: readonly string[];
  readonly showPoweredBy: boolean;
  readonly features: IFeatureCeiling;
  readonly domains: readonly IPartnerDomain[];
  readonly createdAt: string | null;
}

/** A row of the list: the summary and its counts. */
export interface IPartnerRow extends IPartnerSummary {
  readonly universities: number;
  /** Active members. */
  readonly team: number;
  /** Invites not yet accepted. */
  readonly invites: number;
}

export interface IBrandImage {
  /** `/branding/assets/<slug>/<asset>?v=<n>`, served by the API to anyone. */
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly uploadedAt: string;
}

export interface IPartnerBranding {
  readonly name: string;
  readonly shortName: string;
  readonly primary: string;
  readonly secondary: string;
  readonly supportEmail: string | null;
  readonly termsUrl: string | null;
  readonly privacyUrl: string | null;
  readonly websiteUrl: string | null;
  readonly logo: IBrandImage | null;
  readonly logoOnDark: IBrandImage | null;
  readonly icon: IBrandImage | null;
  readonly version: number;
  readonly updatedAt: string | null;
}

export interface IPartnerMember {
  readonly id: string;
  readonly firstname: string;
  readonly lastname: string;
  readonly email: string;
  readonly isOwner: boolean;
  readonly isActive: boolean;
  readonly lastSignInAt: string | null;
  readonly joinedAt: string | null;
}

export interface IPartnerInvite {
  readonly id: string;
  readonly email: string;
  readonly isOwner: boolean;
  readonly expiresAt: string;
  readonly sentAt: string | null;
}

export interface IPartnerTeam {
  readonly members: readonly IPartnerMember[];
  readonly invites: readonly IPartnerInvite[];
  /** Members and live invites together, at most. */
  readonly limit: number;
  readonly emailDomains: readonly string[];
}

export interface IPartnerUniversity {
  readonly id: string;
  readonly name: string;
  readonly acronym: string | null;
  readonly isActive: boolean;
  /** Exported and closed by Acheva: only ever on Acheva's own page. */
  readonly closed?: boolean;
  readonly students: number;
  readonly staff: number;
  /** What it has on: the partner's choice within the ceiling. */
  readonly features: readonly string[];
  /** null: the partner never chose, so everything allowed is on. */
  readonly chosen: readonly string[] | null;
  readonly joinedAt: string | null;
}

export interface IFeatureNeed {
  readonly key: string;
  readonly label: string;
}

/** One switchable feature, as this partner's ceiling has it. */
export interface ICatalogueFeature {
  readonly key: string;
  readonly label: string;
  readonly covers: string;
  readonly whenOff: string | null;
  /** Each group is "any of"; every group must be met. */
  readonly needs: readonly (readonly IFeatureNeed[])[];
  readonly allowed: boolean;
  readonly required: boolean;
}

/** What happens to each university when its partner is suspended. */
export type UniversityOutcome = 'MOVE_TO_ACHEVA' | 'EXPORT_AND_CLOSE';

export interface IUniversityDecision {
  readonly schoolId: string;
  readonly outcome: UniversityOutcome;
}

/** A university the partner held that Acheva exported and closed. */
export interface IClosedUniversity {
  readonly id: string;
  readonly name: string;
  readonly acronym: string | null;
  readonly closedAt: string | null;
  readonly reason: string;
  readonly exportId: string | null;
}

export type UniversityExportStatus = 'PREPARING' | 'READY' | 'FAILED';

/** One ZIP of a university's data, made when it closed. */
export interface IUniversityExport {
  readonly id: string;
  readonly school: string;
  readonly schoolName: string;
  readonly status: UniversityExportStatus;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  /** Bytes. */
  readonly size: number;
  readonly files: readonly { readonly name: string; readonly rows: number }[];
  /** Uploaded documents (receipts, scripts, sheets) packed with it. */
  readonly storedFiles: number;
  /** Documents that could not be read from storage. */
  readonly missingFiles: number;
  readonly error: string | null;
  readonly downloads: number;
}

export interface IPartnerDetail extends IPartnerSummary {
  /** Acheva's own note; never sent to the partner. */
  readonly achevaNote: string | null;
  /** What the partner reads while suspended. */
  readonly suspendedReason: string | null;
  readonly suspendedAt: string | null;
  readonly branding: IPartnerBranding;
  /** null for Acheva's own partner, which has no team. */
  readonly team: IPartnerTeam | null;
  readonly universities: readonly IPartnerUniversity[];
  readonly catalogue: readonly ICatalogueFeature[];
  /** Universities it held that Acheva closed, newest first. */
  readonly closed: readonly IClosedUniversity[];
  /** Every export made of one of them, newest first. */
  readonly exports: readonly IUniversityExport[];
}

export interface IAuditChange {
  readonly field: string;
  readonly from: unknown;
  readonly to: unknown;
}

export interface IAuditEvent {
  readonly id: string;
  readonly at: string;
  readonly action: string;
  readonly actor: { readonly kind: AuditActorKind; readonly name: string };
  readonly summary: string;
  readonly target: { readonly kind: string; readonly label: string } | null;
  readonly changes: readonly IAuditChange[];
}

export interface IAuditPage {
  readonly events: readonly IAuditEvent[];
  /** The cursor for the next page, or null at the end. */
  readonly next: string | null;
}

/** A university still Acheva's own, which can be given to a partner. */
export interface IAssignableUniversity {
  readonly id: string;
  readonly name: string;
  readonly acronym: string | null;
  readonly isActive: boolean;
}

export interface ICreatePartner {
  readonly name: string;
  readonly brandName?: string;
  readonly slug: string;
  readonly serialPrefix: string;
  readonly teamEmailDomains?: readonly string[];
  readonly ownerEmail: string;
  readonly achevaNote?: string;
}

export interface IUpdatePartner {
  readonly name?: string;
  readonly serialPrefix?: string;
  readonly teamEmailDomains?: readonly string[];
  readonly showPoweredBy?: boolean;
  readonly achevaNote?: string;
}

export interface IDomainInput {
  readonly app: PartnerApp;
  readonly host: string;
  readonly verified: boolean;
}

export interface ISentInvite {
  readonly id: string;
  readonly email: string;
  readonly isOwner: boolean;
  readonly expiresAt: string;
}
