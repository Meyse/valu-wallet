// The account switcher of the new Home (Paper page "Accounts - switcher and Add account", draft
// 2026-12-08). Mounted once around the Home stack: the tab bar (long press), the Account tab (pill)
// and Manage open the same sheets from here.
// S1/S2 Select profile, S3 Opening <name>, A1 Add profile, A5 You already have this wallet,
// R1 Remove <name>?, and the password sheet for an account with its own password (old wallet UI).
import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Modal, Platform, Pressable, View} from 'react-native';
import {FIELD_LABEL, Text, TextInput} from '../components/Text';
import {useSelector, useStore} from 'react-redux';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import Sheet, {BackdropSourceContext, SheetDragArea, SheetFrame, SheetScroll} from '../components/Sheet';
import ValuButton, {PairRow, pairButton} from '../components/ValuButton';
import Icon from '../components/Icon';
import {ErrorText} from '../components/Layout';
import {type} from '../theme/tokens';
import {themedStyles, useColors} from '../theme/theme';
import {readBackupStrict} from '../state/backupState';
import {AccountRow, ProfileIcon, ProfilePhoto} from './AccountUi';
import {accountAfterRemoval, accountRows, otherPasswordBody, problemBody, profileDisplayName, switchProblemOf} from './accountList';
import {useProfileLooks} from '../state/profileLook';
import {useModalHandover} from './modalHandover';
import {addAccountParams, addProfileIsTest} from './addProfileNetwork';
import TestnetSheet, {TESTNET_TAPS} from '../onboarding/TestnetSheet';
import {
  fillOpenAccountPublicId,
  isSwitchRunning,
  readPreviousAccount,
  rememberOpenAccount,
  removeOpenAccount,
  switchAccount,
  syncSharedFaceId,
} from './accountActions';

const AccountsContext = createContext(null);
export const useAccounts = () => useContext(AccountsContext);

const PASSWORD_PROPS = Platform.select({
  ios: {textContentType: 'password'},
  default: {autoComplete: 'off', importantForAutofill: 'no'},
});

// Rows of the accounts on the phone, in list order, with the backup mark of each one.
export function useAccountRows() {
  const ctx = useAccounts();
  const accounts = useObjectSelector(state => state.authentication.accounts);
  const openHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const looks = useProfileLooks((accounts ?? []).map(a => a.accountHash));
  return useMemo(
    () => accountRows(accounts ?? [], openHash, ctx?.backups ?? {}, looks),
    [accounts, openHash, ctx?.backups, looks],
  );
}

// S1, S2: "Select profile". A tap on the open row closes the sheet; another row switches (S3).
function SelectAccountSheet({visible, onClose, onDismiss, onPick, onAdd}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  const rows = useAccountRows();
  const scroll = useRef(null);
  return (
    <SheetFrame visible={visible} onClose={onClose} onDismiss={onDismiss} grabber fit cardStyle={styles.selectCard} testID="account-select-sheet">
      <SheetDragArea>
        <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
          Select profile
        </Text>
      </SheetDragArea>
      {/* Figma "Select Profile" (Screens V4, Credentials/ID's): one card, the rows split by a thin
          line, no outline per row. The list scrolls; "Add profile" at the end of the card stays in
          view at any count. */}
      <View style={styles.group}>
        <SheetScroll scrollRef={scroll} style={styles.listScroll} plain bounces={false}>
          {rows.map(row => (
            <View
              key={row.accountHash}
              style={styles.groupItem}
              onLayout={
                row.open
                  ? e => scroll.current?.scrollTo({y: Math.max(0, e.nativeEvent.layout.y - 12), animated: false})
                  : undefined
              }>
              <AccountRow
                row={{...row, line: row.valuId}}
                leading={<ProfilePhoto size={40} uri={row.photo} name={row.name} />}
                trailing={
                  <View style={styles.rowEnd}>
                    <ProfileIcon icon={row.icon} size={32} />
                    {row.open ? <Icon name="checkDisc" /> : null}
                  </View>
                }
                onPress={() => (row.open ? onClose() : onPick(row))}
                style={styles.groupRow}
                testID={`account-select-row-${row.name}`}
              />
            </View>
          ))}
        </SheetScroll>
        <AccountRow
          row={{name: 'Add profile', initial: ''}}
          leading={
            <View style={styles.plusDisc}>
              <Icon name="plus" color={colors.text} />
            </View>
          }
          onPress={onAdd}
          showBackup={false}
          style={styles.groupRow}
          testID="account-select-add"
        />
      </View>
    </SheetFrame>
  );
}

// S3: "Opening Savings" while the open account closes and the other one loads.
function OpeningOverlay({name, visible, onDismiss}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Modal visible={visible} onDismiss={onDismiss} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent>
      <View style={styles.opening} testID="account-opening" accessibilityLiveRegion="polite">
        <ActivityIndicator color={colors.text} size="large" />
        <Text style={[type.label, styles.text]}>{name != null ? `Opening ${name}` : ''}</Text>
      </View>
    </Modal>
  );
}

// An account from the old wallet UI that has its own password. Not drawn: one sheet, as the brief
// decides. On success the account is re-encrypted with the one password, then it opens.
function OtherPasswordSheet({request, visible, onDismiss, onDone}) {
  const colors = useColors('sheet');
  const styles = useStyles('sheet');
  const [value, setValue] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setValue('');
    setError(null);
    setBusy(false);
  }, [request]);
  const submit = async () => {
    if (!request || !value || busy) return;
    setBusy(true);
    let ok = false;
    try {
      ok = await request.check(value);
    } catch (e) {
      ok = false;
    }
    setBusy(false);
    if (ok) onDone(value);
    else setError('Incorrect password. Try again.');
  };
  return (
    <Sheet
      visible={visible}
      onDismiss={onDismiss}
      onClose={() => !busy && onDone(null)}
      grabber
      swipe={!busy}
      // Android: drawn by the app, so no drag closes it while the password is checked.
      holdsAction
      icon={<Icon name="lock48" />}
      title={request ? `Enter the password of ${request.name}` : ''}
      body={otherPasswordBody(request?.sessionDeviceLock === true)}
      testID="account-other-password-sheet"
      buttons={[
        {label: 'Open profile', variant: 'accent', onPress: submit, loading: busy, disabled: !value, testID: 'account-other-password-open'},
        {label: 'Cancel', onPress: () => onDone(null), testID: 'account-other-password-cancel'},
      ]}>
      <View style={{gap: 8}}>
        <Text {...FIELD_LABEL} style={[type.bodyStrong, {color: colors.textSecondary}]}>Password</Text>
        <View style={[styles.field, {borderColor: error ? colors.error : colors.borderFieldStrong}]}>
          <TextInput
            value={value}
            onChangeText={t => {
              setValue(t);
              setError(null);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={submit}
            selectionColor={colors.accent}
            cursorColor={colors.accent}
            accessibilityLabel="Password"
            placeholder="Password"
            placeholderTextColor={colors.textPlaceholder}
            style={[type.bodyLarge, styles.input]}
            testID="account-other-password-input"
            {...PASSWORD_PROPS}
          />
        </View>
        <ErrorText>{error}</ErrorText>
      </View>
    </Sheet>
  );
}

export function AccountsProvider({navigation, children}) {
  const styles = useStyles();
  const store = useStore();
  const root = useRef(null);
  const accounts = useObjectSelector(state => state.authentication.accounts);
  const openHash = useSelector(state => state.authentication.activeAccount?.accountHash);
  const signedIn = useSelector(state => state.authentication.signedIn);
  const [backups, setBackups] = useState({});
  const [select, setSelect] = useState(false);
  const [add, setAdd] = useState(false);
  // Add profile, the hidden testnet switch: 7 taps on the sheet's title open TestnetSheet (one Modal
  // at a time: the Add profile sheet leaves and comes back). addTest: true, false or null (not
  // chosen: the next profile takes the network of the open profile). It holds for one Add profile:
  // opening the sheet again, or starting a profile, clears it.
  const [addTest, setAddTest] = useState(null);
  const [testSheet, setTestSheet] = useState(false);
  const addTaps = useRef(0);
  const openIsTest = useSelector(
    state => Object.keys(state.authentication.activeAccount?.testnetOverrides ?? {}).length > 0,
  );
  // R1: the account and the session the sheet shows; the removal is bound to them.
  const [remove, setRemove] = useState(null);
  const [opening, setOpening] = useState(null);
  const [already, setAlready] = useState(null);
  const [problem, setProblem] = useState(null);
  const [passwordRequest, setPasswordRequest] = useState(null);
  const passwordResolve = useRef(null);
  // The looks of the profiles: a renamed profile shows its shown name in the sheets and the opening
  // overlay, not its stored name (account.id stays the key of its records).
  const looks = useProfileLooks((accounts ?? []).map(a => a.accountHash));
  const looksRef = useRef(looks);
  looksRef.current = looks;
  const shownName = account => profileDisplayName(account, looksRef.current?.[account?.accountHash]);
  // One Modal at a time (QA D2): the next one opens once the one before is gone. Several of these
  // can be set in one step (a switch closes Select and opens Opening); the first in this order shows.
  const wanted =
    opening != null
      ? 'opening'
      : passwordRequest != null
        ? 'password'
        : problem != null
          ? 'problem'
          : already != null
            ? 'already'
            : remove != null
              ? 'remove'
              : testSheet
                ? 'testnet'
                : add
                  ? 'add'
                  : select
                    ? 'select'
                    : null;
  const modals = useModalHandover(wanted);
  const dismissed = key => () => modals.onDismiss(key);

  // A record that could not be read stays out of the map: the UI shows no backup state for it.
  const refreshBackups = useCallback(async () => {
    const list = store.getState().authentication.accounts ?? [];
    const pairs = await Promise.all(
      list.map(async a => {
        try {
          return [a.accountHash, await readBackupStrict(a.accountHash)];
        } catch (e) {
          return null;
        }
      }),
    );
    setBackups(Object.fromEntries(pairs.filter(Boolean)));
  }, [store]);

  useEffect(() => {
    refreshBackups();
  }, [accounts, openHash, refreshBackups]);

  // The public identifier of the open account (address line of the rows, A5) when it has none.
  useEffect(() => {
    if (openHash && signedIn) fillOpenAccountPublicId().catch(() => {});
  }, [openHash, signedIn]);

  // The account open when the new UI starts (a return from the old wallet UI) is the one the next
  // unlock opens (round 2, point 7). After a switch it is the default already: nothing is written.
  useEffect(() => {
    if (openHash && signedIn) rememberOpenAccount();
  }, [openHash, signedIn]);

  // One Face ID state for the accounts of the one password (QA D5): an account from the old wallet
  // UI with the same password, or one just brought under it, follows the others. Also after a
  // return from the old wallet UI (this provider mounts again) and when the account count changes.
  const accountCount = accounts?.length ?? 0;
  useEffect(() => {
    if (openHash && signedIn) syncSharedFaceId().catch(() => {});
  }, [openHash, signedIn, accountCount]);

  // Back to the tabs that are already in the stack (React Navigation 7: navigate would push them).
  const goHome = useCallback(() => {
    navigation.popTo('RedesignTabs', {screen: 'Home'});
  }, [navigation]);

  // A password sheet that is still open when the Home shell goes away (a lock) answers "cancel":
  // the switch that waits on it ends and the next one can start.
  useEffect(
    () => () => {
      const resolve = passwordResolve.current;
      passwordResolve.current = null;
      resolve?.(null);
    },
    [],
  );
  useEffect(() => {
    if (signedIn) return;
    const resolve = passwordResolve.current;
    passwordResolve.current = null;
    setPasswordRequest(null);
    resolve?.(null);
  }, [signedIn]);

  // The provider is gone (the Home shell closed on a lock) or the wallet is locked: answer
  // "cancel" at once, so the switch that asks ends and the next one can start.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const askPassword = useCallback(
    (account, check, {sessionDeviceLock = false} = {}) =>
      new Promise(resolve => {
        if (!mounted.current || store.getState().authentication.signedIn !== true) {
          resolve(null);
          return;
        }
        passwordResolve.current = resolve;
        setOpening(null);
        setPasswordRequest({name: shownName(account), check, sessionDeviceLock});
      }),
    [store],
  );

  const pendingName = useRef(null);
  const onPasswordDone = value => {
    const resolve = passwordResolve.current;
    passwordResolve.current = null;
    setPasswordRequest(null);
    if (value != null && pendingName.current) setOpening(pendingName.current);
    resolve?.(value);
  };

  // S2 row -> S3 -> Home of that account (H2). A failure after the open account closed locks the
  // wallet (the unlock screen then shows); a failure before leaves the open account as it was.
  const switchTo = useCallback(
    async (accountHash, {then} = {}) => {
      const target = (store.getState().authentication.accounts ?? []).find(a => a.accountHash === accountHash);
      if (!target || isSwitchRunning()) return false;
      setSelect(false);
      pendingName.current = shownName(target);
      setOpening(shownName(target));
      try {
        const result = await switchAccount(accountHash, {askPassword});
        if (result === 'switched') {
          goHome();
          then?.();
        }
        return result === 'switched' || result === 'same';
      } catch (e) {
        // A phone lock account: its secret is gone (only its backup opens it), the phone has no lock
        // now, or an earlier prompt is still closing. Else the general problem.
        if (store.getState().authentication.signedIn) setProblem(switchProblemOf(e));
        return false;
      } finally {
        pendingName.current = null;
        setOpening(null);
      }
    },
    [store, askPassword, goHome],
  );

  // Another account opened (or the wallet locked) while R1 was open: close it, remove nothing.
  useEffect(() => {
    if (remove != null && (openHash !== remove.accountHash || signedIn !== true)) setRemove(null);
  }, [remove, openHash, signedIn]);

  const confirmRemove = useCallback(async () => {
    const confirmed = remove;
    setRemove(null);
    if (confirmed == null) return;
    const state = store.getState().authentication;
    const next = accountAfterRemoval(
      state.accounts ?? [],
      state.activeAccount?.accountHash,
      await readPreviousAccount(),
    );
    if (next) setOpening(shownName(next));
    try {
      await removeOpenAccount({accountHash: confirmed.accountHash, sessionEpoch: confirmed.sessionEpoch});
      goHome();
    } catch (e) {
      if (store.getState().authentication.signedIn) setProblem('remove');
    } finally {
      setOpening(null);
    }
  }, [store, goHome, remove]);

  // A1 -> the first step of Add profile, once the sheet is gone (QA D2).
  const startAdd = path => {
    const chosen = addTest;
    setAdd(false);
    setAddTest(null);
    modals.afterIdle(() => navigation.navigate('RedesignAddAccount', addAccountParams(path, chosen)));
  };
  const onAddTitleTap = () => {
    addTaps.current += 1;
    if (addTaps.current >= TESTNET_TAPS) {
      addTaps.current = 0;
      setAdd(false);
      setTestSheet(true);
    }
  };
  // After the switch sheet (Use testnet / Use mainnet / Cancel / swipe away): Add profile again.
  const closeTestSheet = () => {
    setTestSheet(false);
    setAdd(true);
  };

  const value = useMemo(
    () => ({
      backups,
      refreshBackups,
      openSelect: () => {
        refreshBackups();
        setSelect(true);
      },
      openAdd: () => {
        setSelect(false);
        setAddTest(null);
        addTaps.current = 0;
        setAdd(true);
      },
      askRemove: () => {
        const auth = store.getState().authentication;
        const open = auth.activeAccount;
        if (open == null || auth.signedIn !== true) return;
        const record = (auth.accounts ?? []).find(a => a.accountHash === open.accountHash);
        setRemove({
          accountHash: open.accountHash,
          sessionEpoch: auth.sessionEpoch || 0,
          id: open.id,
          name: shownName(open),
          publicId: record?.publicId,
        });
      },
      switchTo,
      // A5: the recovered wallet is an account already. Open it (when it is not the open one),
      // then show the sheet over its Home.
      showAlreadyHave: async account => {
        if (account.accountHash !== store.getState().authentication.activeAccount?.accountHash) {
          const ok = await switchTo(account.accountHash);
          if (!ok) return;
        } else {
          goHome();
        }
        setAlready(account);
      },
    }),
    [backups, refreshBackups, switchTo, store, goHome],
  );

  const alreadyRow = useMemo(
    () => (already ? accountRows([already], null, {}, looks)[0] : null),
    [already, looks],
  );

  return (
    <AccountsContext.Provider value={value}>
      <BackdropSourceContext.Provider value={root}>
        <View ref={root} collapsable={false} style={styles.root}>
          {children}
        </View>
        <SelectAccountSheet
          visible={modals.visible('select')}
          onDismiss={dismissed('select')}
          onClose={() => setSelect(false)}
          onPick={row => switchTo(row.accountHash)}
          onAdd={value.openAdd}
        />
        <SheetFrame
          visible={modals.visible('add')}
          onDismiss={dismissed('add')}
          onClose={() => setAdd(false)}
          grabber
          cardStyle={styles.addCard} testID="account-add-sheet">
          <Pressable accessible={false} focusable={false} onPress={onAddTitleTap} testID="account-add-title-tap">
            <Text style={[type.titleSmall, styles.text]} accessibilityRole="header">
              Add profile
            </Text>
          </Pressable>
          {addProfileIsTest(addTest, openIsTest) ? (
            <Text style={[type.body, styles.test]} testID="account-add-testnet-label">
              Testnet profile
            </Text>
          ) : null}
          <PairRow style={styles.buttons}>
            <ValuButton label="Create a new profile" variant="accent" onPress={() => startAdd('create')} style={pairButton} testID="account-add-create" />
            <ValuButton label="Recover a profile" variant="subtle" onPress={() => startAdd('import')} style={pairButton} testID="account-add-recover" />
          </PairRow>
        </SheetFrame>
        <TestnetSheet
          visible={modals.visible('testnet')}
          onDismiss={dismissed('testnet')}
          onClose={closeTestSheet}
          testProfile={addProfileIsTest(addTest, openIsTest)}
          onConfirm={setAddTest}
          testID="account-add-testnet-confirm"
        />
        <Sheet
          visible={modals.visible('remove')}
          onDismiss={dismissed('remove')}
          onClose={() => setRemove(null)}
          icon={<Icon name="trash48" />}
          title={`Remove ${remove?.name ?? remove?.id ?? ''}?`}
          body="This removes the profile from this phone. You need its recovery phrase to get it back."
          grabber
          testID="account-remove-sheet"
          buttons={[
            {label: 'Keep profile', variant: 'accent', onPress: () => setRemove(null), testID: 'account-remove-keep'},
            {label: 'Remove profile', variant: 'danger', onPress: confirmRemove, testID: 'account-remove-confirm'},
          ]}>
          {remove ? <AccountRow row={accountRows([{id: remove.id ?? '', accountHash: remove.accountHash, publicId: remove.publicId}], null, {}, looks)[0]} showBackup={false} style={styles.itemRow} testID="account-remove-item" /> : null}
        </Sheet>
        <Sheet
          visible={modals.visible('already')}
          onDismiss={dismissed('already')}
          onClose={() => setAlready(null)}
          icon={<Icon name="personCheck48" />}
          title="You already have this profile"
          body="We opened the profile that holds it."
          grabber
          testID="account-already-sheet"
          buttons={[{label: 'Close', onPress: () => setAlready(null), testID: 'account-already-close'}]}>
          {alreadyRow ? <AccountRow row={alreadyRow} showBackup={false} style={styles.itemRow} testID="account-already-item" /> : null}
        </Sheet>
        <Sheet
          visible={modals.visible('problem')}
          onDismiss={dismissed('problem')}
          onClose={() => setProblem(null)}
          title={problem === 'remove' ? 'Profile not removed' : 'Profile not opened'}
          body={problemBody(problem)}
          grabber
          testID="account-problem-sheet"
          buttons={[{label: 'Close', onPress: () => setProblem(null), testID: 'account-problem-close'}]}
        />
        <OtherPasswordSheet
          request={passwordRequest}
          visible={modals.visible('password')}
          onDismiss={dismissed('password')}
          onDone={onPasswordDone}
        />
        <OpeningOverlay name={opening} visible={modals.visible('opening')} onDismiss={dismissed('opening')} />
      </BackdropSourceContext.Provider>
    </AccountsContext.Provider>
  );
}

const useStyles = themedStyles(colors => ({
  root: {flex: 1, backgroundColor: colors.surface},
  text: {color: colors.text},
  test: {color: colors.highlight},
  selectCard: {padding: 24, gap: 20},
  addCard: {padding: 24, gap: 24},
  // Figma: card fill #00000052, radius 24, 16 inside on each side; rows 16 above and below, 8 at
  // the sides; a 1 px #FFFFFF14 line under each account row.
  group: {flexShrink: 1, backgroundColor: colors.fillSubtle, borderRadius: 24, paddingHorizontal: 16, overflow: 'hidden'},
  rowEnd: {flexDirection: 'row', alignItems: 'center', gap: 12},
  groupItem: {borderBottomWidth: 1, borderBottomColor: colors.borderSubtle},
  groupRow: {backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, paddingVertical: 16, paddingLeft: 8, paddingRight: 8, gap: 12},
  listScroll: {flexShrink: 1, flexGrow: 0},
  plusDisc: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttons: {gap: 8},
  itemRow: {backgroundColor: colors.fillItemRow},
  opening: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, backgroundColor: colors.openingBackdrop},
  // The input fills the field (52 high, grows with the system text size), so a tap anywhere on the
  // pill focuses it and large text is not cut (accessibility rules 4 and 6).
  field: {minHeight: 52, justifyContent: 'center', paddingHorizontal: 20, borderRadius: 30, borderWidth: 1, backgroundColor: colors.fillFieldSoft},
  input: {minHeight: 50, color: colors.text, padding: 0, lineHeight: 18},
}));
