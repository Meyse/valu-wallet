/*
  This component takes in the user's password, and upon authorization,
  creates an action to sign the user out, delete their profile data
  from AsyncStorage, and delete them as a user for all coins in 
  activeCoinsList in memory. It then passes that action to the 
  SecureLoading screen, as this process shouldn't be interrupted in 
  any way.
  2025-11-22: Guarded drawer usage for new Settings tab flow.
*/

import React, { Component } from "react";
import { 
  View, 
  ScrollView, 
  Keyboard,
  TextInput as NativeTextInput
} from "react-native";
import { TextInput, Checkbox } from 'react-native-paper'
import Button from '../../../../components/Button'
import { CommonActions } from '@react-navigation/native';
import { deleteProfile, setBiometry } from '../../../../actions/actionCreators';
import { connect } from 'react-redux';
import { checkPinForUser } from '../../../../utils/asyncStore/asyncStore'
import Colors from '../../../../globals/colors';
import Styles from '../../../../styles/index'
import { createAlert, resolveAlert } from "../../../../actions/actions/alert/dispatchers/alert";
import { removeBiometricPassword } from "../../../../utils/keychain/biometrics";
import { readSecret, selectOpenDeviceLock } from "../../../../redesign/unlock/deviceLockUnlock";
import { removeDeviceLockSecret } from "../../../../utils/keychain/deviceLock";
import { readStoredAccounts } from "../../../../utils/asyncStore/authDataStorage";

// After a phone lock profile is deleted: the phone lock secret goes when no stored profile uses it
// any more (as the redesign removal). Best effort; a read error keeps it (a left secret opens nothing).
export const removeUnusedDeviceLockSecret = async ({
  read = readStoredAccounts,
  remove = removeDeviceLockSecret,
} = {}) => {
  try {
    const stored = await read();
    if (!(stored ?? []).some(account => account?.deviceLock === true)) await remove();
  } catch (e) {}
};

// "Lock your wallet" (option B): a phone lock profile has no password to type. The system prompt
// gives its secret, which goes to the same check as a typed password and never into a field.
// Resolves the secret, or null (a cancel or a timed-out prompt is silent).
export const deviceLockPasswordForDelete = async ({read = readSecret, alert = createAlert} = {}) => {
  const result = await read("Authenticate to delete profile");
  if (result.secret != null) return result.secret;
  if (result.state !== "cancelled") {
    await alert(
      "Profile not deleted",
      result.state === "missing"
        ? "This phone can no longer open the wallet. Open the new wallet UI and restore it from your backup."
        : "The phone lock did not open the wallet. Try again.",
    );
  }
  return null;
};

class DeleteProfile extends Component {
  constructor() {
    super();
    this.state = {
      pwd: null,
      confirmSwitch: false,
      errors: {pwd: null, confirmSwitch: null},
      loading: false,
    };
  }

  _handleSubmit = () => {
    Keyboard.dismiss();
    this.validateFormData()
  }

  handleError = (error, field) => {
    let _errors = this.state.errors
    _errors[field] = error

    this.setState({errors: _errors})
  }

  cancel = () => {
    this.props.navigation.dispatch(CommonActions.goBack())
  }

  canDelete = () => {
    return createAlert(
      'Confirm Deletion',
      "Are you sure you would like to delete this profile?",
      [
        {
          text: 'No, take me back',
          onPress: () => resolveAlert(false),
          style: 'cancel',
        },
        {text: 'Yes', onPress: () => resolveAlert(true)},
      ],
      {
        cancelable: false,
      },
    )
  }

  validateFormData = () => {
    const userID = this.props.activeAccount.id
    const { accountHash, biometry } = this.props.activeAccount
    
    if (userID) {
      this.setState({
        errors: {pwd: null, confirmSwitch: null}
      }, () => {
        const _pwd = this.state.pwd
        const _confirmSwitch = this.state.confirmSwitch
        const deviceLocked = this.props.deviceLocked === true
        let _errors = false;
  
        if (!deviceLocked && (!_pwd || _pwd.length < 1)) {
          this.handleError("Required field", "pwd")
          _errors = true
        } 
  
        if (!this.state.confirmSwitch && !_errors) {
          createAlert("Please confirm", "Please confirm you are aware of what deleting your profile entails.")
          _errors = true
        }
  
        if (!_errors) {
          (deviceLocked ? deviceLockPasswordForDelete() : Promise.resolve(_pwd))
          .then((pwd) => {
            if (pwd == null) return false
            return checkPinForUser(pwd, userID).then(() => this.canDelete())
          })
          .then((res) => {
            if (res) {
              let data = {
                task: (_account, _biometry, _deviceLocked) =>
                  this.deleteUser(
                    _account,
                    _biometry,
                    _deviceLocked
                  ),
                message:
                  "Deleting profile, please do not close Verus Mobile",
                input: [this.props.activeAccount, biometry, deviceLocked],
              };
              this.resetToScreen("SecureLoading", data)
            } 
          })
          .catch((error) => {
            console.warn(error)
          })
        } 
      });
    } else {
      createAlert("Error", "No account ID");
    }
  }

  deleteUser = async (account, deleteBiometry, deviceLocked = false) => {
    try {
      if (deleteBiometry) {
        this.props.dispatch(await setBiometry(account.accountHash, false))
        try {
          await removeBiometricPassword(account.accountHash)
        } catch (error) {
          try {
            this.props.dispatch(await setBiometry(account.accountHash, true))
          } catch (restoreError) {
            console.warn(restoreError)
          }
          throw error
        }
      }

      await deleteProfile(account, this.props.dispatch)
      if (deviceLocked) await removeUnusedDeviceLockSecret()
      createAlert("Profile Deleted!", `"${account.id}" profile successfully deleted.`)
    } catch (error) {
      console.warn(error)
      createAlert("Error.", `Failed to delete "${account.id}" profile.`)
      throw error
    }
  }

  authenticatePwd = () => {
    return (
      <TextInput
        dense
        returnKeyType="done"
        onChangeText={(text) => this.setState({ pwd: text })}
        label="Profile Password"
        underlineColor={Colors.primaryColor}
        selectionColor={Colors.primaryColor}
        render={(props) => (
          <NativeTextInput
            autoCapitalize={"none"}
            autoCorrect={false}
            secureTextEntry={true}
            {...props}
          />
        )}
        error={this.state.errors.pwd}
      />
    );
  }

  resetToScreen = (route, data) => {
    const resetAction = CommonActions.reset({
      index: 0, // <-- currect active route from actions array
      routes: [
        { name: route, params: { data: data } },
      ],
    })

    this.props.navigation?.closeDrawer?.();
    this.props.navigation.dispatch(resetAction)
  }

  render() {
    return (
      <View style={Styles.defaultRoot}>
        <ScrollView style={Styles.fullWidth}
          contentContainerStyle={{...Styles.innerHeaderFooterContainerCentered, ...Styles.fullHeight}}>
          {this.props.deviceLocked ? null : (
          <View style={Styles.wideBlock}>
            {this.authenticatePwd()}
          </View>
          )}
            <View style={Styles.wideBlock}>
              <Checkbox.Item
                color={Colors.primaryColor}
                label={"I confirm that I would like to delete my profile, and acknowledge that this action cannot be reversed."}
                status={
                  this.state.confirmSwitch
                    ? "checked"
                    : "unchecked"
                }
                onPress={() => this.setState({confirmSwitch: !this.state.confirmSwitch})}
                mode="android"
              />
            </View>
        </ScrollView>
        <View style={Styles.highFooterContainer}>
          <View style={Styles.standardWidthSpaceBetweenBlock}>
            <Button
              textColor={Colors.warningButtonColor}
              onPress={this.cancel}
            >{"Cancel"}</Button>
            <Button 
              mode="contained"
              onPress={this._handleSubmit}
            >{"Delete"}</Button>
          </View>
        </View>
      </View>
    );
  }
}

const mapStateToProps = (state) => {
  return {
    activeAccount: state.authentication.activeAccount,
    // The stored record (it follows "Add a password"), not the session copy.
    deviceLocked: selectOpenDeviceLock(state),
  }
};

export default connect(mapStateToProps)(DeleteProfile);
