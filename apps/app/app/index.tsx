import { Redirect } from "expo-router";
import { useAuth } from "../src/auth/context";
import { destination } from "../src/auth/routing";
export default function Index() {
  return <Redirect href={destination(useAuth().state)} />;
}
