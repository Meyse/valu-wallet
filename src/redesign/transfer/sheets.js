// The sheets where the user chooses: a coin and its address, a network, the coin to receive, the route.
import React, {useEffect, useMemo, useState} from 'react';
import {View} from 'react-native';
import {Text} from '../components/Text';
import {type} from '../theme/tokens';
import {themedStyles} from '../theme/theme';
import {amountText, chainHeight, estimateText, launchFacts, launchLine, matchesAsset, priceSummary, priceText, targetSections, launchDefinitionOf} from './engine';
import {networkKeyOf} from './form';
import PartSheet from './PartSheet';
import {Card, Disc, HIDDEN, Line, ListRow, Logo, Message, Paragraph, SearchField, SectionTitle, Skeleton, TextButton} from './ui';
import {coinText, networkTime, sourceSub, sourceTitle} from './words';

// From this many rows a list has a search field.
const SEARCH_FROM = 7;

function useStep(visible, first) {
  const [step, setStep] = useState(first);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (!visible) return;
    setStep(first);
    setQuery('');
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps -- each opening starts again
  return {step, setStep, query, setQuery};
}

const SourceIcon = ({source, asset}) => (source.kind === 'private' ? <Disc icon="lock" /> : source.kind === 'verusid' ? <Disc icon="person" /> : <Logo of={asset} />);

// The rows of the addresses of one coin. A private address that still syncs shows, and cannot be chosen.
export function SourceRows({asset, current, hidden, money, onPick}) {
  const rate = money.rate(asset.id);
  return (
    <Card>
      {asset.sources.map((s, i) => (
        <ListRow
          key={`${s.channel}-${s.address}`}
          first={i === 0}
          leading={<SourceIcon source={s} asset={asset} />}
          title={sourceTitle(s)}
          sub={sourceSub(s, asset.sources)}
          value={coinText(s.balance, asset.ticker, hidden)}
          valueSub={hidden || !rate ? null : money.format(rate.multipliedBy(s.balance))}
          chosen={current != null && current.channel === s.channel && current.address === s.address}
          disabled={s.state !== 'ready'}
          onPress={() => onPick(s)}
          testID={`transfer-source-${i}`}
        />
      ))}
    </Card>
  );
}

export function AssetRows({assets, currentId, hidden, onPick}) {
  return (
    <Card>
      {assets.map((a, i) => (
        <ListRow
          key={a.id}
          first={i === 0}
          leading={<Logo of={a} />}
          title={a.name}
          sub={a.name === a.ticker ? null : a.ticker}
          value={hidden ? HIDDEN : amountText(a.total)}
          valueSub={hidden ? null : a.fiatText ?? 'No price'}
          chosen={a.id === currentId}
          disabled={!a.sources.length}
          onPress={() => onPick(a)}
          testID={`transfer-coin-${a.id}`}
        />
      ))}
    </Card>
  );
}

// title: "Send" or "You pay". first: 'coin', or 'address' (the addresses of the coin that is chosen).
export function CoinSheet({visible, onClose, onDismiss, title, first = 'coin', assets, current, hidden, money, onPick}) {
  const {step, setStep, query, setQuery} = useStep(visible, first);
  const [asked, setAsked] = useState(null);
  const asset = assets.find(a => a.id === (step === 'address' && asked && first === 'coin' ? asked : current?.coin.id)) ?? null;
  const found = assets.filter(a => matchesAsset(a, query));
  const pick = source => {
    onPick(source);
    onClose();
  };
  const pickAsset = a => {
    if (a.sources.length === 1 && a.ready.length === 1) return pick(a.ready[0]);
    setAsked(a.id);
    return setStep('address');
  };
  const addresses = step === 'address' && asset;
  return (
    <PartSheet visible={visible} onClose={onClose} onDismiss={onDismiss} onBack={step === 'address' && first === 'coin' ? () => setStep('coin') : undefined} title={addresses ? (title === 'Send' ? 'Send from' : 'Pay from') : title} step={step} testID="transfer-coin-sheet">
      {addresses ? (
        <SourceRows asset={asset} current={current} hidden={hidden} money={money} onPick={pick} />
      ) : (
        <>
          {assets.length >= SEARCH_FROM ? <SearchField value={query} onChangeText={setQuery} label="Search currencies" testID="transfer-coin-search" /> : null}
          {found.length ? <AssetRows assets={found} currentId={current?.coin.id} hidden={hidden} onPick={pickAsset} /> : <Empty>{assets.length ? 'No matching coins.' : 'You have no coins you can use here.'}</Empty>}
        </>
      )}
    </PartSheet>
  );
}

export function Empty({children}) {
  const styles = useStyles();
  return (
    <Text style={[type.body, styles.empty]} accessibilityLiveRegion="polite">
      {children}
    </Text>
  );
}

function LoadingRows() {
  return (
    <Card>
      {[0, 1, 2].map(i => (
        <ListRow key={i} first={i === 0} leading={<Skeleton width={36} height={36} />} title={<Skeleton />} label="Loading" />
      ))}
    </Card>
  );
}

function NetworkRows({networks, currentKey, onPick}) {
  return (
    <Card>
      {networks.map((n, i) => (
        <ListRow
          key={networkKeyOf(n)}
          first={i === 0}
          leading={<Logo of={{logoId: n.networkLogoId}} />}
          title={n.networkName}
          sub={`Arrives as ${n.ticker}`}
          value={networkTime(n)}
          chosen={networkKeyOf(n) === currentKey}
          onPress={() => onPick(n)}
          testID={`transfer-network-${i}`}
        />
      ))}
    </Card>
  );
}

// "Arrives on" of a send. networks: useNetworks.
export function NetworkSheet({visible, onClose, networks, current, onPick}) {
  return (
    <PartSheet visible={visible} onClose={onClose} title="Arrives on" testID="transfer-network-sheet">
      <NetworkRows
        networks={networks.networks}
        currentKey={networkKeyOf(current)}
        onPick={n => {
          onPick(n);
          onClose();
        }}
      />
    </PartSheet>
  );
}

// The block height of each chain that launches a coin of the list, for "Launches in 3 days".
function useHeights(targets, active) {
  const ids = [...new Set(targets.filter(t => t.isPrelaunch).map(t => launchDefinitionOf(t)?.launchsystemid).filter(Boolean))].sort().join(',');
  const [heights, setHeights] = useState({});
  useEffect(() => {
    if (!active || !ids) return undefined;
    let alive = true;
    ids.split(',').forEach(id => chainHeight(id).then(height => alive && setHeights(h => ({...h, [id]: height}))));
    return () => {
      alive = false;
    };
  }, [ids, active]);
  return heights;
}

// "You receive": the coins, then the networks of one that is on several. openTarget: start at the networks of this one.
export function TargetSheet({visible, onClose, onDismiss, convert, openTarget = null, onChooseCoin}) {
  const {targets, source, target, network} = convert;
  const {step, setStep, query, setQuery} = useStep(visible, openTarget ? 'network' : 'coin');
  const [asked, setAsked] = useState(null);
  const heights = useHeights(targets.targets, visible);
  const sections = useMemo(() => targetSections(targets.targets, query), [targets.targets, query]);
  const chosen = targets.targets.find(t => t.id === (asked ?? openTarget)) ?? null;
  useEffect(() => {
    if (visible) setAsked(null);
  }, [visible]);
  const pick = (t, n) => {
    convert.pickTarget(t.id, n ? networkKeyOf(n) : null);
    onClose();
  };
  const rows = list => (
    <Card>
      {list.map((t, i) => (
        <ListRow
          key={t.id}
          first={i === 0}
          leading={<Logo of={t} />}
          title={t.name}
          sub={t.isPrelaunch ? launchLine(launchFacts(launchDefinitionOf(t), {height: heights[launchDefinitionOf(t)?.launchsystemid] ?? null})) : t.networks.length > 1 ? `${t.networks.length} networks` : t.ticker === t.name ? null : t.ticker}
          chosen={t.id === target?.id}
          chevron={t.networks.length > 1}
          onPress={() => {
            if (t.networks.length === 1) return pick(t, null);
            setAsked(t.id);
            return setStep('network');
          }}
          testID={`transfer-target-${t.id}`}
        />
      ))}
    </Card>
  );
  const networks = step === 'network' && chosen;
  return (
    <PartSheet visible={visible} onClose={onClose} onDismiss={onDismiss} onBack={networks && !openTarget ? () => setStep('coin') : undefined} title={networks ? `Receive ${chosen.name} on` : 'You receive'} step={step} testID="transfer-target-sheet">
      {networks ? (
        <NetworkRows networks={chosen.networks} currentKey={chosen.id === target?.id ? networkKeyOf(network) : null} onPick={n => pick(chosen, n)} />
      ) : targets.loading ? (
        <LoadingRows />
      ) : targets.problem ? (
        <>
          <Message>Conversion routes are unavailable.</Message>
          <TextButton label="Try again" onPress={targets.retry} center testID="transfer-target-retry" />
        </>
      ) : !targets.targets.length ? (
        <>
          <Empty>{source ? `You cannot convert ${source.coin.display_ticker} now. Choose another coin to pay with.` : 'Choose a coin to pay with first.'}</Empty>
          {onChooseCoin ? <TextButton label="Choose another coin" onPress={onChooseCoin} center /> : null}
        </>
      ) : (
        <>
          {targets.targets.length >= SEARCH_FROM ? <SearchField value={query} onChangeText={setQuery} label="Search currencies" testID="transfer-target-search" /> : null}
          {sections.count === 0 ? <Empty>No matching coins.</Empty> : null}
          {sections.popular.length ? <SectionTitle>Popular</SectionTitle> : null}
          {sections.popular.length ? rows(sections.popular) : null}
          {sections.more.length ? <SectionTitle>{sections.popular.length ? 'More' : 'Coins'}</SectionTitle> : null}
          {sections.more.length ? rows(sections.more) : null}
          {sections.prelaunch.length ? <SectionTitle>Before launch</SectionTitle> : null}
          {sections.prelaunch.length ? rows(sections.prelaunch) : null}
        </>
      )}
    </PartSheet>
  );
}

const toneOf = level => (level === 'danger' ? 'danger' : level === 'warning' ? 'warning' : undefined);

// "Price and route". From the Convert page: with the routes to choose from (quotes) and a smaller amount.
// From Review: the facts only (price, route name).
export function PriceSheet({visible, onClose, price, pay, receive, routeName, quotes, onUse}) {
  const styles = useStyles();
  const facts = [
    price?.market ? {label: 'Market price', value: `1 ${pay} = ${priceText(price.market)} ${receive}`} : null,
    price?.unit ? {label: 'Your price', value: `1 ${pay} ≈ ${priceText(price.unit)} ${receive}`, spoken: `Your price, 1 ${pay} is about ${priceText(price.unit)} ${receive}`} : null,
    price?.percentText ? {label: 'Slippage', value: price.lossText ? `${price.lossText} (${price.percentText})` : price.percentText, tone: toneOf(price.level)} : null,
    !quotes && routeName ? {label: 'Route', value: routeName} : null,
  ].filter(Boolean);
  const rows = quotes?.rows ?? [];
  return (
    <PartSheet visible={visible} onClose={onClose} title="Price and route" buttons={[{label: 'Done', onPress: onClose}]} testID="transfer-price-sheet">
      {facts.length ? (
        <Card>
          {facts.map((f, i) => (
            <Line key={f.label} {...f} first={i === 0} />
          ))}
        </Card>
      ) : null}
      {rows.length ? (
        <Card style={styles.next}>
          {rows.map((r, i) => (
            <ListRow
              key={r.key}
              first={i === 0}
              radio
              chosen={r.selected}
              title={r.name}
              tag={r.best && rows.length > 1 ? quotes.bestLabel : null}
              sub={r.output == null ? 'Estimate unavailable.' : null}
              value={r.output == null ? null : `≈ ${estimateText(r.output)}`}
              label={[r.name, r.best && rows.length > 1 ? quotes.bestLabel : null, r.output == null ? 'Estimate unavailable' : `about ${estimateText(r.output)} ${receive}`].filter(Boolean).join(', ')}
              onPress={() => quotes.pickRoute(r.key)}
              testID={`transfer-route-${i}`}
            />
          ))}
        </Card>
      ) : null}
      {quotes?.nextCount > 0 && rows.length ? (
        <View style={styles.more}>
          {quotes.checkingMore ? <Text style={[type.bodyStrong, styles.quiet]}>{`Checking ${quotes.nextCount} routes…`}</Text> : <TextButton label={`Check ${quotes.nextCount} more routes`} onPress={quotes.checkMore} center testID="transfer-check-more" />}
          <Text style={[type.bodySmall, styles.quiet]}>{`${quotes.checked} of ${quotes.total} checked`}</Text>
        </View>
      ) : null}
      {quotes?.suggestion?.amount ? (
        <Card style={styles.next}>
          <ListRow
            first
            leading={<Disc icon="swapv" />}
            title={`Use ${amountText(quotes.suggestion.amount)} ${pay} instead`}
            sub={`Slippage ${quotes.suggestion.percentText}`}
            chevron
            onPress={() => {
              onUse(quotes.suggestion.amount);
              onClose();
            }}
            testID="transfer-smaller-amount"
          />
        </Card>
      ) : null}
    </PartSheet>
  );
}

export const priceOf = convert => {
  const {source, network, quotes, check, money} = convert;
  if (!source || !network || quotes.output == null || !check.amount) return null;
  return priceSummary({
    amount: check.amount,
    output: quotes.output,
    marketPrice: quotes.rough ? null : quotes.marketPrice,
    pay: {currencyId: source.coin.id, ticker: source.coin.display_ticker},
    receive: {currencyId: network.currencyId, ticker: network.ticker},
    money,
  });
};

export function EstimateSheet({visible, onClose}) {
  return (
    <PartSheet visible={visible} onClose={onClose} title="Estimated amount" buttons={[{label: 'Done', onPress: onClose}]} testID="transfer-estimate-sheet">
      <Paragraph>
        The network sets the final amount when it processes your conversion. All conversions through the same basket in one block get the same price. Other conversions in that block can move your amount up or down.
      </Paragraph>
    </PartSheet>
  );
}

const useStyles = themedStyles(colors => ({
  quiet: {color: colors.textSecondary},
  empty: {color: colors.textSecondary, textAlign: 'center', paddingVertical: 20, paddingHorizontal: 12},
  next: {marginTop: 14},
  more: {alignItems: 'center', gap: 2, paddingTop: 12},
}));
