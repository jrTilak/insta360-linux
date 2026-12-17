import { createRoot } from "react-dom/client";
import { createTheme, MantineProvider } from "@mantine/core";
import "@mantine/core/styles.css";
import "./styles.css";
import App from "./App";

const theme = createTheme({
  fontFamily: "system-ui,sans-serif",
  primaryColor: "teal",
  defaultRadius: "md",
  cursorType: "pointer",
  colors: {
    dark: [
      "#f2f4f6",
      "#ced1d7",
      "#a3a8b2",
      "#858b96",
      "#444751",
      "#30333b",
      "#25282f",
      "#1b1d23",
      "#14161a",
      "#101114",
    ],
  },
});
createRoot(document.getElementById("root")!).render(
  <MantineProvider theme={theme} forceColorScheme="dark">
    <App />
  </MantineProvider>,
);
