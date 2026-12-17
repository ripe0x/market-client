import Image, { type StaticImageData } from "next/image";
import styles from "../Docs.module.css";

export function Diagram({ src, alt }: { src: StaticImageData; alt: string }) {
  return (
    <figure className={styles.diagram}>
      <a href={src.src} target="_blank" rel="noopener noreferrer">
        <Image src={src} unoptimized alt={alt} />
      </a>
      <figcaption>Open the diagram for a larger view.</figcaption>
    </figure>
  );
}
