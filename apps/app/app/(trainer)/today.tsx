import { Text } from "react-native";
import { AccountActions } from "../../src/auth/account-actions";
import { Page, styles } from "../../src/ui/forms";

export default function Today() {
  return (
    <Page title="Today">
      <Text style={styles.text}>No classes to show.</Text>
      <AccountActions />
    </Page>
  );
}
