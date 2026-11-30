import { Suspense } from "react";
import TextbookReader from "@/features/yijing/TextbookReader";
export default function Page() { return <Suspense fallback={null}><TextbookReader /></Suspense>; }
