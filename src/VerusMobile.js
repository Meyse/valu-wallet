import React from "react";
import {
  LogBox,
  Alert,
  AppState,
  Platform,
  View,
  Linking,
  Image
} from "react-native";
import Modal from './components/Modal'
import RootStackScreens from './containers/RootStack/RootStackScreens';
import { 
  fetchUsers, 
  loadServerVersions,
  loadCachedHeaders,
  loadEthTxReceipts,
  initSettings,
  fetchActiveCoins,
  requestSeedData,
  initNotifications,
  initInstanceKey
} from './actions/actionCreators';
import {
  initCache,
  clearCachedVersions,
  updateActiveCoinList,
  checkAndSetVersion,
  purgeUnusedCoins,
  clearCachedVrpcResponses
} from './utils/asyncStore/asyncStore'
import { connect } from 'react-redux';
import { ENABLE_VERUS_IDENTITIES } from '../env/index'
import AlertModal from "./components/Alert";
import { activateKeyboardListener, updateDeeplinkUrl } from "./actions/actionDispatchers";
import Colors from "./globals/colors";
import { CoinLogos } from "./utils/CoinData/CoinData";
import { Portal } from 'react-native-paper';
import SendModal from "./components/SendModal/SendModal";
import { NavigationContainer } from "@react-navigation/native";
import LoadingModal from "./components/LoadingModal/LoadingModal";
import { CoinDirectory } from "./utils/CoinData/CoinDirectory";
import { removeInactiveCurrencyDefinitions } from "./utils/asyncStore/currencyDefinitionStorage";
import { removeInactiveContractDefinitions } from "./utils/asyncStore/contractDefinitionStorage";
import { initInstance } from "./utils/auth/authBox";
import { SecureStorage } from "./utils/keychain/secureStore";
import { recoverPasswordMigration } from "./utils/asyncStore/authDataStorage";
import { VerusLogo, ValuLogo, ValuSeperator } from "./images/customIcons";
import Styles from "./styles/index";
import { getRedesignState, loadRedesignFlag } from "./redesign/state/redesignState";
import { preloadWelcome } from "./redesign/state/welcomeState";
import { preloadBackup } from "./redesign/state/backupState";
import { dropPlainStoredNames } from "./redesign/credentials/identityNameStore";
import RedesignSplash, { useSplashIsRedesigned } from "./redesign/onboarding/RedesignSplash";
export class VerusMobile extends React.Component {
  constructor(props) {
    super(props);
    this.state = {
      loading: true,
      securityCover: false
    };
  }

  // TODO: Implement own lifecycle manager to account for 
  // android "inactivity"
  _handleAppStateChange(nextAppState) {
    if (Platform.OS === 'ios') {
      if (nextAppState === "active" && this.state.securityCover == true) {
        this.setSecurityCover(false)
      } else if (nextAppState === "inactive" && this.state.securityCover == false) {
        this.handleInactivity()
      }
    }
  };

  handleInactivity() {
    if (this.props.sendModal.type == null) {
      this.setSecurityCover(true)
    }
    
    // TODO: Add lock on app re-entry
    // if (this.props.signedIn) {
    //   this.props.dispatch(signOut())
    // }
  }

  setSecurityCover(cover) {
    this.setState({
      securityCover: cover
    })
  }

  setLoading(loading) {
    this.setState({
      loading
    })
  }

  async initializeStorage(secureStorageInitialization = SecureStorage.initializeWithKeychain()) {
    // A test build kept issuer names in plain AsyncStorage: removed first, also when the start fails
    // or the wallet stays locked. Never throws.
    dropPlainStoredNames()
    try {
      // Load secret credential from keychain to decrypt data storage, and if loaded successfully, 
      // cycle secret credential with a newly generated one
      await secureStorageInitialization;
      // Redesign switch (UI only): read it before the first route is chosen.
      await loadRedesignFlag();

      // Resolve any reset interrupted between its journaled storage writes
      // before consumers read password-protected records.
      await recoverPasswordMigration();

      // Clear cached electrum versions, TODO: Figure out what should trigger a cache clear on startup of server 
      //versions. (The action that triggers it should indicate a server upgraded it's 
      //version)
      await clearCachedVersions();

      // Initialize app settings
      const settingsAction = await initSettings();
      this.props.dispatch(settingsAction);

      this.props.dispatch(initInstanceKey(await initInstance()));

      CoinDirectory.setVrpcOverrides(settingsAction.settings.generalWalletSettings ? settingsAction.settings.generalWalletSettings.vrpcOverrides : {});

      await clearCachedVrpcResponses()

      const usedCoins = await purgeUnusedCoins()
      await removeInactiveCurrencyDefinitions(usedCoins)
      await removeInactiveContractDefinitions(usedCoins)

      await CoinDirectory.populateEthereumContractDefinitionsFromStorage()
      await CoinDirectory.populatePbaasCurrencyDefinitionsFromStorage()

      await initCache()

      // Checks and saves current app version to storage
      await checkAndSetVersion()

      // Update coin list to new style introduced in earlier version
      await updateActiveCoinList()

      // Load in users from storage
      const usersAction = await fetchUsers()
      this.props.dispatch(usersAction)

      // Redesign: the Home records (welcome and backup card) of every account, so Home has them
      // in its first frame. One small read, done while the reads below run.
      const accountHashes = (usersAction?.payload?.accounts ?? []).map(account => account?.accountHash)
      const homeRecords = getRedesignState().enabled
        ? Promise.all([preloadWelcome(accountHashes), preloadBackup(accountHashes)])
        : null

      // Load in in-app notification from storage
      this.props.dispatch(await initNotifications())

      // Load in active coins from storage
      this.props.dispatch(await fetchActiveCoins())

      // Load electrum server versions from cache in storage
      await loadServerVersions(this.props.dispatch)

      // Load cached block headers from block header cache
      await loadCachedHeaders(this.props.dispatch)

      // Load cached eth tx receipts from eth tx receipt cache
      await loadEthTxReceipts(this.props.dispatch)

      await homeRecords

      this.setLoading(false)
    } catch (err) {
      console.error(err)

      Alert.alert("Error", err.message)
      this.setLoading(false)
    }
  }

  componentDidMount() {
    LogBox.ignoreLogs(['EventEmitter']);

    activateKeyboardListener()

    AppState.addEventListener("change", (nextAppState) => this._handleAppStateChange(nextAppState));

    const secureStorageInitialization = SecureStorage.initializeWithKeychain();
    this.initializeStorage(secureStorageInitialization);

    // Handle deeplinks
    Linking.addEventListener("url", async ({ url }) => {
      try {
        await secureStorageInitialization;
      } catch (e) {
        return;
      }

      updateDeeplinkUrl(url)
    })

    const updateUrlState = async () => {
      try {
        await secureStorageInitialization;
      } catch (e) {
        return;
      }

      const url = await Linking.getInitialURL()

      updateDeeplinkUrl(url)
    }

    updateUrlState()

    if (ENABLE_VERUS_IDENTITIES) {
      this.props.dispatch(requestSeedData());
    }
  }

  render() {    
    const VrscLogo = CoinLogos.VRSC.light

    return (
      <View style={{ flex: 1 }}>
        <Portal.Host>
          <AlertModal />
          {this.props.sendModal.type != null && <SendModal />}
          {this.props.loadingModal.visible && <LoadingModal />}
          <NavigationContainer>
            <RootStackScreens
              hasAccount={this.props.accountsLength > 0}
              loading={this.state.loading}
              signedIn={this.props.signedIn}
            />
          </NavigationContainer>
        </Portal.Host>
        <Modal
          // Redesign: the dark splash shows at once. A fade let the screen under it show through
          // for about a quarter second between the launch screen and the splash.
          animationType={this.state.loading && !getRedesignState().enabled ? "fade" : "none"}
          transparent={false}
          visible={this.state.securityCover || this.state.loading}
        >
          <SplashCover />
        </Modal>
      </View>
    );
  }
}

// R01 Splash when the redesign is on; the old white splash when it is off.
const SplashCover = () => {
  const redesigned = useSplashIsRedesigned();
  if (redesigned) return <RedesignSplash />;
  return (
    <View
      style={[
        {
          width: "100%",
          height: "100%",
          backgroundColor: "white",
        },
        {
          alignItems: "center",
          justifyContent: "center",
        },
      ]}
    >
      <Image source={ValuLogo} style={Styles.valuSplashLogo} />
    </View>
  );
};

const mapStateToProps = (state) => {
  return {
    accountsLength: state.authentication.accounts.length,
    signedIn: state.authentication.signedIn,
    sendModal: state.sendModal,
    loadingModal: state.loadingModal
  }
};

export default connect(mapStateToProps)(VerusMobile);
