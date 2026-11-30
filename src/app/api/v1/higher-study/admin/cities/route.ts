import {
  makeListHandler,
  makeCreateHandler,
} from "@/lib/higher-study/admin-factory";
import { cityConfig } from "../_configs";

export const dynamic = "force-dynamic";

export const GET = makeListHandler(cityConfig);
export const POST = makeCreateHandler(cityConfig);
