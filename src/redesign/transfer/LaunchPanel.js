// The page of a coin before its launch (M05): when it launches, "Convert at launch", the user's conversions
// that wait, and what the launch needs.
import React, {useCallback, useEffect, useState} from 'react';
import {View} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {Text} from '../components/Text';
import ValuButton from '../components/ValuButton';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {ADDRESS_TYPE, amountText, currencyDisplay, launchLine, loadLaunch, ownAddresses, ownPreconversions, useMoney} from './engine';
import {Card, HIDDEN, Line, ListRow, Logo, Message, SectionTitle, TextButton} from './ui';

// The launch facts of a coin, or null: it has launched, or it is no launched currency. A failed request says nothing:
// the page then shows the coin as before.
export function useLaunch(coin) {
  const [found, setFound] = useState({id: null, launch: null});
  const id = coin?.id ?? null;
  useEffect(() => {
    if (!id) return undefined;
    let alive = true;
    loadLaunch(coin).then(launch => alive && setFound({id, launch}), () => {});
    return () => {
      alive = false;
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps -- one request for each coin
  return found.id === id ? found.launch : null;
}

export default function LaunchPanel({coin, launch, hidden, onConvert}) {
  const styles = useStyles();
  const money = useMoney();
  const focused = useIsFocused();
  const addresses = useObjectSelector(state => ownAddresses(state, {addressType: ADDRESS_TYPE.VERUS}).map(o => o.address));
  const key = addresses.join(',');
  const [own, setOwn] = useState({rows: [], failed: false});
  const load = useCallback(() => {
    let alive = true;
    ownPreconversions({systemId: coin.system_id, currencyId: coin.currency_id, addresses: key ? key.split(',') : []}).then(
      rows => alive && setOwn({rows, failed: false}),
      () => alive && setOwn(o => ({...o, failed: true})),
    );
    return () => {
      alive = false;
    };
  }, [coin.system_id, coin.currency_id, key]);
  // Again after a conversion: the page has the focus again.
  useEffect(() => (focused ? load() : undefined), [focused, load]);
  const list = amounts => amounts.map(a => `${amountText(a.amount)} ${a.ticker}`).join(' + ');
  const facts = [
    launch.minimums.length ? {label: 'Needed to launch', value: list(launch.minimums)} : null,
    launch.collected.length ? {label: 'Now', value: list(launch.collected)} : null,
    launch.maximums.length ? {label: 'Maximum', value: list(launch.maximums)} : null,
    launch.initialSupply ? {label: 'Supply at launch', value: `${amountText(launch.initialSupply)} ${coin.display_ticker}`} : null,
  ].filter(Boolean);
  return (
    <View testID="transfer-launch">
      <Text style={[type.titleSmall, styles.text, styles.center]} accessibilityRole="header">
        {launchLine(launch)}
      </Text>
      {launch.dateText ? <Text style={[type.body, styles.quiet, styles.center]}>{launch.dateText}</Text> : null}
      <ValuButton label="Convert at launch" onPress={onConvert} style={styles.button} testID="transfer-launch-convert" />
      {own.rows.length || own.failed ? <SectionTitle>Your conversions</SectionTitle> : null}
      {own.failed ? (
        <>
          <Message>Your conversions could not be loaded.</Message>
          <TextButton label="Try again" center onPress={load} />
        </>
      ) : null}
      {own.rows.length ? (
        <Card>
          {own.rows.map((row, i) => (
            <ListRow
              key={`${row.txid}-${row.currencyId}`}
              first={i === 0}
              leading={<Logo of={currencyDisplay(row.currencyId)} />}
              title={hidden ? `${HIDDEN} ${row.ticker}` : `${amountText(row.amount)} ${row.ticker}`}
              sub={row.pending ? 'Pending' : 'Waiting for launch'}
              value={hidden ? null : money.textOf(row.amount, currencyDisplay(row.currencyId).coinId)}
            />
          ))}
        </Card>
      ) : null}
      {facts.length ? <SectionTitle>Launch</SectionTitle> : null}
      {facts.length ? (
        <Card>
          {facts.map((f, i) => (
            <Line key={f.label} first={i === 0} {...f} />
          ))}
        </Card>
      ) : null}
    </View>
  );
}

const useStyles = themedStyles(colors => ({
  text: {color: colors.text},
  quiet: {color: colors.textSecondary, marginTop: 4},
  center: {textAlign: 'center'},
  button: {marginTop: 20, marginHorizontal: 26},
}));
