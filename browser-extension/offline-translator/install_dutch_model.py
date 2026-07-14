#!/usr/bin/env python3
import argostranslate.package


def main():
    print("Updating Argos package index...")
    argostranslate.package.update_package_index()

    available = argostranslate.package.get_available_packages()

    nl_to_en = next(
        (
            pkg
            for pkg in available
            if pkg.from_code == "nl" and pkg.to_code == "en"
        ),
        None,
    )

    if nl_to_en is None:
        raise RuntimeError("No Dutch -> English Argos package found in index.")

    print("Downloading Dutch -> English model...")
    package_path = nl_to_en.download()

    print("Installing model...")
    argostranslate.package.install_from_path(package_path)

    print("Done. Dutch -> English model is installed.")


if __name__ == "__main__":
    main()
