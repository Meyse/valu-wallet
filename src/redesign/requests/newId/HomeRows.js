// The Home rows of the IDs that requesters make for the user (row.js), with their small sheet. The same
// parts as the Valu ID row (home/IdentityRow.js, credentials/ValuIdHex.js), above the open requests.
import React, {useEffect, useRef, useState} from 'react';
import {useStore} from 'react-redux';
import Sheet from '../../components/Sheet';
import {Text} from '../../components/Text';
import {AFTER_DISMISS, useAfterDismiss} from '../../components/useAfterDismiss';
import {breakableId} from '../../credentials/breakableId';
import {requestAnswered, requestTimesHold, useOpenRequests} from '../../credentials/credentialRequests';
import ValuIdHex from '../../credentials/ValuIdHex';
import {type} from '../../theme/tokens';
import {themedStyles} from '../../theme/theme';
import IdentityRow from '../../home/IdentityRow';
import {REQUEST_ROUTE} from '../registry';
import {newIdRowFor} from './row';
import {isOnItsWay} from './store';
import {dismissNewId, useNewIdWatch} from './watch';

const keyOf = record => `${record.network}:${record.iAddress}`;

// [{record, row}] for Home.
export function useNewIdRows() {
  const ids = useNewIdWatch();
  // Drawn again when a request is answered or expires (an open request leaves the list then).
  useOpenRequests();
  const waiting = ids.some(isOnItsWay);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!waiting) return undefined;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [waiting]);
  return ids
    .map(record => {
      const answered = !!record.hex && requestAnswered(record.hex);
      const open = !!record.hex && !answered && requestTimesHold(record.hex, record.link);
      return {record, row: newIdRowFor(record, {now: Math.max(now, record.at), open, answered})};
    })
    .filter(r => r.row);
}

// rows: useNewIdRows(). below: a Home row is above these. blocked: no row opens now (the identity check starts).
export function NewIdRows({rows, navigation, below = false, blocked = false}) {
  const store = useStore();
  const styles = useStyles();
  const next = useAfterDismiss();
  const [openKey, setOpenKey] = useState(null);
  const opened = openKey ? rows.find(r => keyOf(r.record) === openKey && r.row.sheet) ?? null : null;
  // The sheet keeps its last words while it closes.
  const shown = useRef(null);
  if (opened) shown.current = opened;
  useEffect(() => {
    if (openKey && !opened) setOpenKey(null);
  }, [openKey, opened]);
  const dismiss = record => dismissNewId(record, store.getState);
  const openRequest = record =>
    navigation.navigate(REQUEST_ROUTE, {requestHex: record.hex, ...(record.link ? {link: record.link} : null), ...(record.status === 'ready' ? {signWith: `${record.network}:${record.iAddress}`} : null)});
  const {record, row} = shown.current ?? {};
  const button = row?.sheet.button;
  const act = () => {
    setOpenKey(null);
    if (button.action === 'request') next.after('request', () => openRequest(record), AFTER_DISMISS);
    else dismiss(record);
  };
  return (
    <>
      {rows.map((r, i) => (
        <IdentityRow
          // A new state is a new row: a close motion never carries over to it.
          key={`${keyOf(r.record)}-${r.row.state}`}
          row={r.row}
          style={below || i > 0 ? styles.below : null}
          art={<ValuIdHex state={r.row.state} size="tile" />}
          busy={blocked}
          hint={r.row.opens === 'request' ? 'Opens the sign-in' : 'Opens details'}
          onPress={() => (r.row.opens === 'request' ? openRequest(r.record) : setOpenKey(keyOf(r.record)))}
          onClose={() => dismiss(r.record)}
          testID="home-new-id-row"
        />
      ))}
      <Sheet
        visible={!!opened}
        onClose={() => setOpenKey(null)}
        onDismiss={() => next.dismissed('request')}
        art={row ? <ValuIdHex state={row.state} size="sheet" /> : null}
        title={row?.sheet.title ?? ''}
        body={row?.sheet.body}
        buttons={button ? [{label: button.label, variant: button.action === 'request' ? 'accent' : 'secondary', onPress: act, testID: 'home-new-id-sheet-button'}] : []}
        testID="home-new-id-sheet">
        {row ? (
          <Text style={[type.bodyLarge, styles.text]} testID="home-new-id-sheet-id">
            {breakableId(row.fqn)}
          </Text>
        ) : null}
      </Sheet>
    </>
  );
}

const useStyles = themedStyles(colors => ({
  below: {marginTop: 12},
  text: {color: colors.text},
}));
