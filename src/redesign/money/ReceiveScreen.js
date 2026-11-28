// Receive (Paper p-8-0, F01-F05, X01-X03): choose an asset, then its QR and address.
// The address is the wallet's own, from the same keys as the old Receive screen (logic/money.js,
// src/selectors/address.js). When the wallet has no address for a type, the screen says so and
// shows no QR: never a sample address. The QR holds the plain address (as the old screen).
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useFocusEffect} from '@react-navigation/native';
import {BackHandler, Clipboard, Platform, Pressable, ScrollView, Share, StatusBar, StyleSheet, Text, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import QRCode from 'react-native-qrcode-svg';
import {useObjectSelector} from '../../hooks/useObjectSelector';
import {extractDisplaySubWallets} from '../../utils/subwallet/extractSubWallets';
import Icon from '../components/Icon';
import {BackdropSourceContext} from '../components/Sheet';
import {formatFiat} from '../logic/balances';
import {formatAmount, receiveOptions} from '../logic/money';
import {colors, fonts, type} from '../theme/tokens';
import {CoinAvatar, ComingSheet, isVerusCoin} from './parts';
import {useMoneyData} from './useMoneyData';

const IS_ANDROID = Platform.OS === 'android';
const noPad = IS_ANDROID ? {includeFontPadding: false} : null;

const KIND_LABEL = {transparent: 'Transparent', private: 'Private', verusid: 'VerusID'};
const KIND_HINT = {
  transparent: 'Public address. Anyone can see its payments.',
  private: 'Private address. Payments to it are hidden.',
  verusid: 'Your VerusID. Share the name or the i-address.',
};
const REQUEST = {
  title: 'Request amount comes later',
  body: 'This build cannot make a payment request yet. To make one now, open the old wallet UI in Settings.',
};
const TOAST_MS = 2000;

function TitleBar({onClose, toast}) {
  return (
    <View style={styles.titleBar}>
      {/* Paper F05 / X01: the toast takes the place of the title; the toast is not opaque. */}
      <Text style={[styles.title, toast && styles.hidden]} accessibilityRole="header">
        Receive
      </Text>
      <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close" hitSlop={4} testID="receive-close">
        <Icon name="closeThin" />
      </Pressable>
      {toast === 'copied' ? (
        <View style={styles.toast} accessibilityLiveRegion="polite" testID="receive-toast-copied">
          <Icon name="checkGreen" />
          <Text style={[type.labelSmall, styles.text]}>Copied</Text>
        </View>
      ) : toast === 'share-failed' ? (
        <View style={styles.toastError} accessibilityLiveRegion="polite" testID="receive-toast-share-failed">
          <Icon name="alertRed" />
          <Text style={[type.bodyStrong, styles.text, {flex: 1}]}>The share sheet could not be opened. Try again.</Text>
        </View>
      ) : null}
    </View>
  );
}

function ChooseAsset({assets, symbol, hidden, onPick}) {
  return (
    <View style={styles.chooser}>
      <Text style={[type.title, styles.text]} accessibilityRole="header">
        Choose an asset
      </Text>
      {assets.length ? (
        <View style={styles.list}>
          {assets.map(asset => {
            const fiat = formatFiat(asset.fiat);
            return (
              <Pressable
                key={asset.key}
                onPress={() => onPick(asset.coin.id)}
                accessibilityRole="button"
                accessibilityLabel={`Receive ${asset.name}`}
                testID={`receive-asset-${asset.coin.id}`}
                style={({pressed}) => [styles.pickRow, pressed && styles.pressed]}>
                <CoinAvatar coin={asset.coin} size={32} ringColor={colors.surfaceSheet} />
                <Text style={[type.label, styles.text, {flex: 1}]} numberOfLines={1}>
                  {asset.name}
                </Text>
                <View style={styles.pickEnd}>
                  <Text style={[type.label, styles.text]} numberOfLines={1}>{hidden ? '••••' : !asset.known || fiat == null ? '—' : `${symbol}${fiat}`}</Text>
                  <Text style={[type.caption, {color: colors.textSecondary}]} numberOfLines={1}>
                    {hidden ? '••••' : asset.known ? `${formatAmount(asset.crypto)} ${asset.ticker}` : '—'}
                  </Text>
                </View>
                <Icon name="chevronRight" />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={[styles.emptyCard, styles.list]} testID="receive-no-assets">
          <Text style={[type.label, styles.text]}>No assets to show</Text>
          <Text style={[type.body, styles.center, {color: colors.textSecondary}]}>Add an asset in Manage assets to receive it.</Text>
        </View>
      )}
    </View>
  );
}

function TypeControl({options, kind, onChange}) {
  return (
    <View style={styles.segment} accessibilityRole="tablist">
      {options.map(o => {
        const on = o.kind === kind;
        return (
          <Pressable
            key={o.kind}
            onPress={() => onChange(o.kind)}
            accessibilityRole="tab"
            accessibilityState={{selected: on}}
            testID={`receive-type-${o.kind}`}
            style={[styles.segmentItem, on && styles.segmentOn]}>
            <Text style={[type.bodyStrong, {color: on ? colors.text : colors.textSecondary}]}>{KIND_LABEL[o.kind]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function CopyRow({label, value, onPress, testID}) {
  return (
    <Pressable onPress={onPress} style={styles.idRow} accessibilityRole="button" accessibilityLabel={`Copy ${label}`} testID={testID}>
      <Text style={[type.caption, {color: colors.textSecondary}]}>{label}</Text>
      <Text style={[type.bodyStrong, styles.text, styles.idValue]} numberOfLines={1} ellipsizeMode="middle">
        {value}
      </Text>
    </Pressable>
  );
}

export default function ReceiveScreen({navigation}) {
  const insets = useSafeAreaInsets();
  const root = useRef(null);
  const {assets, symbol, showBalance} = useMoneyData('live');
  const keys = useObjectSelector(state => state.authentication.activeAccount?.keys);
  const allSubWallets = useObjectSelector(state => extractDisplaySubWallets(state));
  const [coinId, setCoinId] = useState(null);
  const [kind, setKind] = useState(null);
  const [toast, setToast] = useState(null);
  const [request, setRequest] = useState(false);
  const toastTimer = useRef(null);

  const asset = assets.find(a => a.coin.id === coinId) ?? null;
  const options = useMemo(
    () => (coinId ? receiveOptions({keys, coinId, subWallets: allSubWallets[coinId] ?? []}) : []),
    [keys, coinId, allSubWallets],
  );
  // The first type shown is kept. If it goes away (a sub-wallet stops), no address shows until
  // the user chooses again: a payer must never scan another type than the one the user chose.
  const option = kind ? options.find(o => o.kind === kind) ?? null : options[0] ?? null;
  const typeGone = kind != null && option == null;
  const address = option?.address ?? null;

  useEffect(() => {
    if (coinId && kind == null && options.length) setKind(options[0].kind);
  }, [coinId, kind, options]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);

  // A "Copied" toast belongs to the address it copied: clear it when the shown address changes.
  useEffect(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, [address]);

  // Android Back: from an asset to the asset list, then out. Only while this screen has focus.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!coinId) return false;
        setCoinId(null);
        return true;
      });
      return () => sub.remove();
    }, [coinId]),
  );

  const showToast = next => {
    clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  const copy = value => {
    if (!value) return;
    Clipboard.setString(value);
    showToast('copied');
  };

  const share = async () => {
    if (!address) return;
    try {
      await Share.share({message: address});
    } catch (e) {
      showToast('share-failed');
    }
  };

  const pick = id => {
    setCoinId(id);
    setKind(null);
  };

  const verus = asset && isVerusCoin(asset.coin);

  return (
    <BackdropSourceContext.Provider value={root}>
      <View ref={root} collapsable={false} style={[styles.root, {paddingTop: insets.top}]} testID="receive-screen">
        <StatusBar barStyle="light-content" />
        <TitleBar onClose={() => navigation.goBack()} toast={toast} />
        <ScrollView contentContainerStyle={{paddingBottom: insets.bottom + 24}} showsVerticalScrollIndicator={false}>
          {!asset ? (
            <ChooseAsset assets={assets} symbol={symbol} hidden={!showBalance} onPick={pick} />
          ) : (
            <View style={styles.detail}>
              <Pressable
                onPress={() => setCoinId(null)}
                style={styles.chip}
                accessibilityRole="button"
                accessibilityLabel={`${asset.name}. Choose another asset`}
                testID="receive-chip">
                <CoinAvatar coin={asset.coin} size={24} ringColor={colors.surfaceSheet} />
                <Text style={[type.bodyStrong, styles.text, styles.chipName]} numberOfLines={1}>
                  {asset.name}
                </Text>
                <Icon name="chevronDownSmall" />
              </Pressable>

              {/* The control shows only when the asset has more than one address type (Paper note:
                  other chains have one address only). */}
              {options.length > 1 || (typeGone && options.length) ? <TypeControl options={options} kind={kind} onChange={setKind} /> : null}
              {option ? <Text style={[styles.hint, options.length > 1 ? null : styles.hintAlone]}>{KIND_HINT[option.kind]}</Text> : null}

              {address ? (
                <View style={styles.qrBox} testID="receive-qr">
                  <QRCode value={address} size={232} ecl="H" backgroundColor="#FFFFFF" color="#000000" />
                  {verus ? (
                    <View style={styles.qrLogoTile} pointerEvents="none">
                      <View style={styles.qrLogo}>
                        <Icon name="verusCoin" size={26} />
                      </View>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.noAddress} testID="receive-no-address">
                  <Text style={[type.label, styles.text, styles.center]}>No address available</Text>
                  <Text style={[styles.hint, {marginTop: 0}]}>
                    {options.length > 1 || (typeGone && options.length) ? 'Choose another address type.' : 'This wallet has no receive address for this asset.'}
                  </Text>
                </View>
              )}

              {option?.kind === 'verusid' && address ? (
                <View style={styles.idCard}>
                  <CopyRow label="Name" value={option.name} onPress={() => copy(option.name)} testID="receive-id-name" />
                  <View style={styles.idDivider} />
                  <CopyRow label="i-address" value={address} onPress={() => copy(address)} testID="receive-address" />
                </View>
              ) : (
                <Pressable onPress={() => copy(address)} disabled={!address} style={styles.addressWrap} accessibilityRole="button" accessibilityLabel="Copy address">
                  {/* R- and 0x addresses stay on one line (no lone last character); long
                      private addresses wrap. */}
                  <Text
                    style={styles.address}
                    selectable
                    testID="receive-address"
                    {...(address && address.length <= 48 ? {numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.75} : null)}>
                    {address ?? ' '}
                  </Text>
                </Pressable>
              )}

              <View style={[styles.buttons, !address && styles.off]}>
                <Pressable
                  onPress={() => copy(address)}
                  disabled={!address}
                  accessibilityRole="button"
                  accessibilityState={{disabled: !address}}
                  testID="receive-copy"
                  style={({pressed}) => [styles.button, styles.copyButton, pressed && styles.pressed]}>
                  <Icon name="copy" />
                  <Text style={[type.label, styles.text]}>Copy address</Text>
                </Pressable>
                <Pressable
                  onPress={share}
                  disabled={!address}
                  accessibilityRole="button"
                  accessibilityState={{disabled: !address}}
                  testID="receive-share"
                  style={({pressed}) => [styles.button, styles.shareButton, pressed && styles.pressed]}>
                  <Icon name="share" />
                  <Text style={[type.label, {color: colors.textOnPrimary}]}>Share</Text>
                </Pressable>
              </View>

              <Pressable onPress={() => setRequest(true)} style={styles.request} accessibilityRole="button" testID="receive-request">
                <Text style={[type.label, styles.text]}>Request amount</Text>
                <Icon name="chevronRight" />
              </Pressable>
            </View>
          )}
        </ScrollView>
        <ComingSheet topic={request ? REQUEST : null} onClose={() => setRequest(false)} testID="receive-request-sheet" />
      </View>
    </BackdropSourceContext.Provider>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.surfaceSheet},
  text: {color: colors.text},
  center: {textAlign: 'center'},
  pressed: {opacity: 0.7},
  titleBar: {height: 44, marginHorizontal: 16, alignItems: 'center', justifyContent: 'center'},
  title: {fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, color: colors.titleBar, ...noPad},
  close: {position: 'absolute', left: 0, top: 0, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fillIconButton},
  hidden: {opacity: 0},
  toast: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: 147,
    height: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.toast,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toastError: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    minHeight: 56,
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    backgroundColor: colors.toastError,
    borderWidth: 1,
    borderColor: colors.toastErrorBorder,
  },
  chooser: {paddingHorizontal: 16, paddingTop: 24},
  list: {marginTop: 22, gap: 8},
  pickRow: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
  pickEnd: {alignItems: 'flex-end', gap: 2, flexShrink: 0, maxWidth: '50%'},
  emptyCard: {
    height: 160,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
  detail: {paddingTop: 16, alignItems: 'center'},
  chip: {height: 36, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 6, paddingRight: 14, maxWidth: '100%', backgroundColor: colors.fillIconButton},
  chipName: {flexShrink: 1},
  segment: {
    alignSelf: 'stretch',
    marginTop: 18,
    marginHorizontal: 16,
    height: 44,
    padding: 3,
    gap: 2,
    flexDirection: 'row',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
  segmentItem: {flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent'},
  segmentOn: {backgroundColor: colors.fillIconButton, borderColor: colors.segmentOn},
  hint: {marginTop: 14, fontFamily: fonts.regular, fontSize: 13, lineHeight: 16, color: colors.textSecondary, textAlign: 'center', ...noPad},
  hintAlone: {marginTop: 18},
  qrBox: {marginTop: 18, width: 256, height: 256, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center'},
  qrLogoTile: {position: 'absolute', left: 90, top: 90, width: 76, height: 76, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center'},
  qrLogo: {width: 56, height: 56, borderRadius: 28, backgroundColor: colors.assetVrsc, alignItems: 'center', justifyContent: 'center'},
  noAddress: {
    marginTop: 18,
    width: 256,
    height: 256,
    padding: 24,
    gap: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderDashed,
    backgroundColor: colors.fillEmptyBox,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressWrap: {marginTop: 20, minHeight: 32, paddingHorizontal: 40, alignSelf: 'stretch'},
  address: {fontFamily: fonts.semibold, fontSize: 13, lineHeight: 16, color: colors.text, textAlign: 'center', ...noPad},
  idCard: {
    alignSelf: 'stretch',
    marginTop: 16,
    marginHorizontal: 16,
    paddingVertical: 6,
    paddingHorizontal: 20,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
  idRow: {height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16},
  idValue: {flexShrink: 1, textAlign: 'right'},
  idDivider: {height: 1, backgroundColor: colors.borderSubtle},
  buttons: {alignSelf: 'stretch', marginTop: 12, marginHorizontal: 16, flexDirection: 'row', gap: 8},
  off: {opacity: 0.15},
  button: {flex: 1, height: 50, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8},
  copyButton: {backgroundColor: colors.accent},
  shareButton: {backgroundColor: colors.primary},
  request: {
    alignSelf: 'stretch',
    marginTop: 16,
    marginHorizontal: 16,
    height: 52,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.fillSubtle,
  },
});
