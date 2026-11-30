import {
  makeGetHandler,
  makeUpdateHandler,
  makeDeleteHandler,
} from "@/lib/higher-study/admin-factory";
import { countryConfig } from "../../_configs";

export const dynamic = "force-dynamic";

export const GET = makeGetHandler(countryConfig);
export const PUT = makeUpdateHandler(countryConfig);
export const DELETE = makeDeleteHandler(countryConfig);
