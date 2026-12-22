import { HomePage, useNavigation } from "@handijitcom/app-kit/react";
import type { FC } from "react";

import type { Route } from "../routes";

/** Bugün (TASARIM section 3): what to do now and the one main action. */
const TodayPage: FC = () => {
  const navigation = useNavigation<Route>();
  return (
    <HomePage
      primaryAction={{
        label: "Firma bilgilerini aç",
        onClick: () =>
          navigation.navigate({ view: "settings", section: "company" }),
      }}
      tiles={[]}
      nextUp={[]}
      emptyNextUp={{ text: "Bekleyen iş yok." }}
    />
  );
};

export { TodayPage };
