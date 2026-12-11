# Partial sharing contract (wallet and credential lab), v1.5, 2026-12-11

v1.5 (after the fourth Codex review): to split a credential, the issuer signature record must have exactly one
65-byte signature entry (the record cannot drop an entry; the wallet checks that entry at Send), `hashType` 1
(BLAKE2b, what the daemon writes for every lab credential) or 5 (SHA-256), and `sigType` 1. Each salt is 16 to
32 bytes: 32 is what the daemon writes for every lab credential; Monkins's spec gives no size. When a requested
JPEG photo holds EXIF location data, the sheet says "This photo contains location data." in that row (the photo
is signed, so the wallet cannot remove it). The wallet looks up the parents of linked IDs and recipient names
only after the request passed its checks, and recipient names only of items whose MMR check holds and that
have not expired. Known and accepted: the library's parser ignores bytes after the end of the outer signature
record; the wallet compares the re-encoded record, so those bytes never leave the wallet.

v1.4 (after the third Codex review): one rule for a partial share: every byte that leaves is a value the sheet
shows, or one of a fixed, known set of values. So the wallet refuses to split a credential when the issuer
signature record holds bytes past its declared signatures, key names or bound hashes, or a signed hash that is
not the root; when an asked leaf has a mimetype outside `text/plain`, `image/png`, `image/jpeg`, or signed
bytes other than its key, mimetype and value; when the hash vector is not exactly the daemon's bytes (wrapper
version 1); or when the MMR descriptor has another version or an unknown hash type. A flat leaf keeps a known
mimetype (so text shows as text). The wallet also checks the issuer signature of the item just before it
sends it, refuses a `requestID` that is not an i-address, and refuses a POST address it cannot send to before
the confirm step. New: issuer requirement on salts (section 3) and question 8.

v1.3 (after the Codex review): search values match as UTF-8 text only (no hashes); a partial share sends the
root and hash vector as object data only and each leaf as its hashed bytes; it is refused when a leaf has no
salt, a salt under 16 bytes, or a salt that another leaf also has.

v1.2: Monkins's spec `valu-wallet/docs/userdatatestmobile.md` (2026-02-23, tag **[spec]**) found; it confirms the
partial format and UTF-8 search values. Change: a partial share holds ONLY the requested keys (no automatic
recipient leaf). v1.1: `requestID` is optional (as the library has it). The old wallet screens keep answering only
CREDENTIAL + FULL_DATA (with login credentials); ATTESTATION and PARTIAL_DATA go to the redesigned share sheet.

Sources: `verus-typescript-primitives` d5e3068 (wallet pin), upstream Verus Mobile `redesign` 78f16f81,
valu-wallet `main` 7b90be21 (old Valu code by Monkins: `createAttestationResponse.js`, `valuCompatibility.js`),
credential lab `a7b7442`. Tags: **[lib]** from the library, **[VM]** from upstream Verus Mobile,
**[Valu]** from Monkins's old Valu code in this wallet, **[spec]** Monkins's user data spec, **[ours]** our choice.

## 1. The request (all variants)

One signed `GenericRequest` (testnet flag on VRSCTEST), optionally with an Authentication detail (recipient
constraints), plus exactly one `UserDataRequestDetails`:

| Field | Value |
|---|---|
| `requestType` | `ATTESTATION` (1) for a stored signed credential/pass **[lib, spec 9.1]**. `CREDENTIAL` (3) is accepted with the same meaning **[spec 9.2, PR #1]**. `CLAIM` (2): refused **[ours]**: the wallet stores no claims (the spec allows it). |
| `dataType` | `FULL_DATA` (1) or `PARTIAL_DATA` (2) **[lib]**. `COLLECTION` (3): refused for now **[ours]**. |
| `searchDataKey` | 1 or more `{<VDXF key i-address>: Buffer}` **[lib]**. Empty Buffer = the credential has this key, any value. Non-empty = the UTF-8 leaf text, e.g. `{ATTESTATION_NAME: "Valu Proof of Humanity"}` **[spec 5, 9.1]** (see 2). |
| `searchDataKeyHashType` | Default SHA256 (5) **[lib]**. Used only for hashed search values (see 2). |
| `requestedKeys` | `PARTIAL_DATA`: 1 or more key i-addresses, no duplicates, required **[lib: FLAG_HAS_REQUESTED_KEYS]**. `FULL_DATA`: must be absent **[ours]**. |
| `signer` | Optional i-address: the issuer that must have signed the credential **[lib]**, **[VM: requestedSigner.js]**. It is not the answering ID. |
| `requestID` | Should be set **[lib: optional]**: the DataResponse copies it. Without it the response's requestHash still binds the answer. |
| `encryptResponseToAddress` (envelope) | Required Sapling address **[VM: userDataRequestValidator.js]**. |
| `responseURIs` (envelope) | Optional POST or redirect. None = the wallet signs and sends nothing. |

Variants the lab must make and the wallet must accept:

- **A. Whole credential**: `ATTESTATION`, `FULL_DATA`, search `{IDENTITY_DRIVINGLICENCE_IDNUMBER: ""}`.
- **B. Selected fields**: `ATTESTATION`, `PARTIAL_DATA`, search `{ATTESTATION_NAME: ""}` or a field key,
  `requestedKeys [IDENTITY_FIRSTNAME, IDENTITY_LASTNAME]`.
- **C. Search by title**: `PARTIAL_DATA`, search `{ATTESTATION_NAME: utf8("Proof of personhood")}`,
  `requestedKeys [ATTESTATION_NAME, IDENTITY_FIRSTNAME]` (Monkins's example; put `ATTESTATION_NAME` in
  `requestedKeys` when the verifier wants proof of the title, see 3).
- **D. Limit to an issuer**: any of A to C plus `signer = <issuer i-address>`.
- Spec 7 and 10.2 also want an Authentication detail first and `responseURIs`; the wallet does not require
  them yet **[ours]** (the lab's requests have neither). The lab should add both to its new variants.
- **E. Legacy type**: A or B with `requestType CREDENTIAL` (same result as ATTESTATION).

## 2. How the wallet finds the credential [ours unless tagged]

A stored item answers when **all** of these hold (upstream matched only the first search entry **[VM]**; we
require every entry, which is stricter):
1. it passed the wallet's own checks at receive time (issuer signature, every leaf hash in the MMR, root);
2. **every** search entry matches a leaf with the same key (nested key, or flat label), and the value matches:
   empty = any; else the UTF-8 bytes of the leaf text equal the value **[spec 5]**. Hashed values are not
   matched **[ours]**: the sheet could not show the user which value a match confirms. The sheet shows each
   text value ("From a credential where the date of birth is ...") before Send;
3. `signer` (if set) equals the i-address of the credential's signature `identityID`;
4. `PARTIAL_DATA`: the credential holds **each** requested key exactly once (missing or duplicate key = it does
   not fit; no half answer);
5. it was issued to the answering ID, and it has not expired (existing rules from PR #1).
Several fit: the user picks one; none fit: the sheet says "No matching credential" and sends nothing.

## 3. The response

`GenericResponse` (requestID and requestHash of the request, signed by the answering ID, details encrypted to
`encryptResponseToAddress`) **[VM]** with one `DataResponseDetails` **[lib]**: `requestID` = the
UserDataRequest's `requestID`; `data` = `DataDescriptor{objectdata: VdxfUniValue[{MMRDescriptor},{SignatureData}]}`
(the same shape PR #1 sends for FULL_DATA).

- **FULL_DATA**: the stored `MMRDescriptor` unchanged (all leaves) and the issuer's `SignatureData`.
- **PARTIAL_DATA** **[Valu: createAttestationResponseBuffer, "particular leaf + proof + signature"]**: a new
  `MMRDescriptor` with the same `version` and hash types, `mmrRoot` and `mmrHashes` (the full vector of salted
  leaf hashes, which is the proof) as object data only, and `dataDescriptors` = only the shared leaves in their
  original order **[spec 6, 8.2]**, each as its object data and salt (a flat leaf also keeps its label, the
  field name, and its mimetype when it is `text/plain`, `image/png` or `image/jpeg`) **[ours]**. Descriptor
  versions are the default (1); the MMR descriptor keeps version 1, SHA-256 leaf hashes and its MMR hash type. Refused when any leaf of the credential has no salt, a salt under
  16 bytes, or a salt another leaf has **[ours]**: the hash of a hidden leaf would then show its value. Shared leaves = exactly the requested keys. A verifier that wants to
  bind the credential to the responder asks for `IDENTITY_ATTESTATION_RECIPIENT` (its value is then the
  answering ID). The issuer's `SignatureData` unchanged in its bytes: the wallet rebuilds it from its parsed
  parts and refuses the split when the rebuilt record differs (bytes past the declared 65-byte signature,
  key names, bound hashes, a `signatureHash` that is not the root), when it has more than one signature entry,
  or when `hashType` is not 1 or 5 or `sigType` is not 1 (v1.5). Salts: 16 to 32 bytes (v1.5).
- **Issuer requirement (salts)** **[ours, question 8]**: each leaf's salt is at least 16 bytes from a secure
  random source, independent for each leaf and each credential, and never derived from public data (the field
  position, the key, the credential, the recipient). The wallet cannot check this. If an issuer derives salts
  from public data, a verifier who gets a partial share can compute the salted hash of each possible value of a
  hidden field with few values (for example `over18`: "true" or "false") and find it in the vector: the hidden
  value leaks. The wallet refuses only what it can see: a missing, short or reused salt.
- Never: a leaf that was not requested, a search-key leaf that was not requested, the stored item's cached
  display data, or a second credential.

## 4. How the verifier checks a partial response

1. Response: signature by the answering ID at its height; requestID and requestHash equal the request **[VM]**.
2. Decrypt the details; find the one DataResponse whose `requestID` equals the UserDataRequest `requestID`.
3. Issuer: `SignatureData.signatureHash` = `mmrRoot` (byte-reversed hex, as the lab checks now);
   `verifysignature` of the root by `SignatureData.identityID`; that ID equals `signer` when the request set one.
4. Root: parse `mmrHashes` (VectorUint256), build the MMR over **all** hashes, compare with `mmrRoot`.
5. Each shared leaf: SHA256(objectdata + salt) equals a hash in the vector, each at a different index.
   The count check of the full check (hashes = leaves) does **not** apply to PARTIAL_DATA.
6. Keys: the set of shared keys equals `requestedKeys`. A missing or extra key fails the check. "Issued to
   the signer" can be checked only when the request asked for the recipient key (else: not checked). Nested leaves prove the key; flat leaves do not
   (the label is outside the hash): report "key not signed" (same rule as today).
7. Revealed beyond the values: the issuer, the number of leaves and their salted hashes (no values).

## 5. What the wallet refuses (sheet shows the reason, nothing is signed)

Unsigned request; request signature that does not verify (existing envelope validator); wrong network;
`CLAIM`; `COLLECTION`; `PARTIAL_DATA` without requested keys; `FULL_DATA` with requested keys; duplicate or
invalid requested keys; a search value that is not readable UTF-8 text; a `requestID` that is not an
i-address; a POST response address that is not HTTPS (before the confirm step); no encryption address; more
than one UserDataRequest or other details mixed in (PR #1 rule). At Send: an issuer signature that does not
verify (also for items the old screens stored without that check), or that cannot be checked now. Not a refusal: no stored item fits (sheet says so).

## 6. Questions for Monkins (provisional answer in use)

1. Which `requestType` for a stored signed credential: ATTESTATION or CREDENTIAL? Upstream Verus Mobile uses
   CREDENTIAL for login credentials in the identity. *Provisional: ATTESTATION; CREDENTIAL also accepted.*
2. Are non-empty search values plain UTF-8 or hashes (`searchDataKeyHashType` suggests hashes)?
   *Provisional: UTF-8 only (your spec section 5); hashes are not matched.*
3. Is the full hash vector the agreed proof, or do you want MMR inclusion proofs per leaf?
   *Provisional: the full vector (your spec section 6 and createAttestationResponseBuffer).*
4. Should a partial share always include the recipient leaf (it binds the credential to the responder)?
   *Provisional: no, only when asked; your spec says only the requested keys.*
5. Must all search entries match, or only the first (Verus Mobile)? *Provisional: all.*
6. Should a partial share of flat (key-not-signed) leaves be refused? *Provisional: allowed and listed as today.*
7. Must the wallet refuse a user data request without an Authentication detail or without responseURIs
   (spec 10.2)? *Provisional: not yet; the sheet says "signed only" when there is no response address.*
8. Do Valu issuers make each leaf salt with a secure random generator, independent for each leaf and each
   credential? A salt derived from public data (for example from the field position) lets a verifier test
   the possible values of a hidden field with few values. *Provisional: the wallet assumes yes (section 3,
   issuer requirement) and refuses only missing, short and reused salts. A wallet-side check for salts that
   look patterned would catch only crude cases, so it is not built.*
