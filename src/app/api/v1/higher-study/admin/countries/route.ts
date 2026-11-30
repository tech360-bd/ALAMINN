import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { countryConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(countryConfig);
export const POST = makeCreateHandler(countryConfig);
