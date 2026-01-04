#!/bin/bash
# Script de Diagnostic USB - Air Leakage Test System
# Identifie les problèmes de montage USB dupliqués

set -euo pipefail

echo "============================================================"
echo "Diagnostic USB - Montages et Périphériques"
echo "Date: $(date '+%Y-%m-%d %H:%M:%S')"
echo "============================================================"
echo ""

# Couleurs pour output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Fonction pour afficher avec couleur
print_status() {
    local status=$1
    local message=$2
    case $status in
        "OK")
            echo -e "${GREEN}✓${NC} $message"
            ;;
        "WARNING")
            echo -e "${YELLOW}⚠${NC} $message"
            ;;
        "ERROR")
            echo -e "${RED}✗${NC} $message"
            ;;
        *)
            echo "  $message"
            ;;
    esac
}

# 1. Vérifier les devices USB branchés
echo "1. Périphériques USB Détectés par le Kernel"
echo "----------------------------------------------"
lsblk -o NAME,SIZE,TYPE,MOUNTPOINT,UUID,LABEL | grep -E "(NAME|sd[a-z])" || echo "Aucun périphérique USB trouvé"
echo ""

# 2. Analyser les montages actuels
echo "2. Analyse des Points de Montage"
echo "----------------------------------------------"
if command -v findmnt >/dev/null 2>&1; then
    echo "Montages USB (findmnt) :"
    findmnt -t vfat,exfat,ntfs,ext4 -o SOURCE,TARGET,UUID,SIZE,USED,AVAIL,USE% 2>/dev/null | \
        grep -E "(SOURCE|/dev/sd|/media)" || echo "Aucun montage USB trouvé"
else
    echo "Montages USB (/proc/mounts) :"
    grep -E "^/dev/sd[a-z][0-9]+" /proc/mounts | awk '{print $1, $2, $3}' || echo "Aucun montage USB trouvé"
fi
echo ""

# 3. Détecter les doublons
echo "3. Détection des Montages Dupliqués"
echo "----------------------------------------------"

# Créer des tableaux associatifs pour détecter les doublons
declare -A device_mounts
declare -A mountpoint_devices
declare -A uuid_devices

has_duplicates=false

while IFS= read -r line; do
    # Extraire device, mountpoint, uuid
    device=$(echo "$line" | awk '{print $1}')
    mountpoint=$(echo "$line" | awk '{print $2}')
    uuid=$(lsblk -no UUID "$device" 2>/dev/null || echo "NO_UUID")
    
    # Vérifier si le device est déjà monté ailleurs
    if [[ -n "${device_mounts[$device]:-}" ]]; then
        print_status "ERROR" "Device $device monté plusieurs fois :"
        echo "    Montage 1: ${device_mounts[$device]}"
        echo "    Montage 2: $mountpoint"
        has_duplicates=true
    else
        device_mounts[$device]=$mountpoint
    fi
    
    # Vérifier si le point de montage est utilisé par plusieurs devices
    if [[ -n "${mountpoint_devices[$mountpoint]:-}" ]]; then
        print_status "ERROR" "Point de montage $mountpoint utilisé par plusieurs devices :"
        echo "    Device 1: ${mountpoint_devices[$mountpoint]}"
        echo "    Device 2: $device"
        has_duplicates=true
    else
        mountpoint_devices[$mountpoint]=$device
    fi
    
    # Vérifier si le même UUID est utilisé par plusieurs devices
    if [[ "$uuid" != "NO_UUID" ]]; then
        if [[ -n "${uuid_devices[$uuid]:-}" ]]; then
            print_status "WARNING" "UUID $uuid partagé par plusieurs devices :"
            echo "    Device 1: ${uuid_devices[$uuid]}"
            echo "    Device 2: $device"
            echo "    → Ceci peut indiquer des clés USB clonées ou partitions miroir"
            has_duplicates=true
        else
            uuid_devices[$uuid]=$device
        fi
    fi
done < <(grep -E "^/dev/sd[a-z][0-9]+" /proc/mounts 2>/dev/null | awk '{print $1, $2}')

if [ "$has_duplicates" = false ]; then
    print_status "OK" "Aucun doublon détecté"
fi
echo ""

# 4. Vérifier les règles udev actives
echo "4. Règles udev Actives"
echo "----------------------------------------------"
if [ -f /etc/udev/rules.d/99-usb-air-leakage-test.rules ]; then
    print_status "WARNING" "Ancien système de règles ACTIF : 99-usb-air-leakage-test.rules"
    echo "    → Ce fichier devrait être désactivé (.disabled)"
else
    print_status "OK" "Ancien système de règles désactivé"
fi

if [ -f /etc/udev/rules.d/99-usb-storage-systemd.rules ]; then
    print_status "OK" "Nouveau système de règles présent : 99-usb-storage-systemd.rules"
else
    print_status "ERROR" "Nouveau système de règles ABSENT"
fi
echo ""

# 5. Vérifier les services systemd actifs
echo "5. Services systemd USB Actifs"
echo "----------------------------------------------"
systemctl list-units 'usb-storage@*' --no-legend 2>/dev/null | while read -r unit rest; do
    status=$(systemctl is-active "$unit" 2>/dev/null || echo "inactive")
    device=$(echo "$unit" | sed 's/usb-storage@//' | sed 's/.service//')
    
    if [ "$status" = "active" ]; then
        print_status "INFO" "Service actif : $unit → /dev/$device"
    else
        print_status "WARNING" "Service inactif : $unit"
    fi
done

if ! systemctl list-units 'usb-storage@*' --no-legend 2>/dev/null | grep -q .; then
    print_status "WARNING" "Aucun service usb-storage actif"
fi
echo ""

# 6. Vérifier les permissions des montages
echo "6. Permissions des Points de Montage"
echo "----------------------------------------------"
for mountpoint in /media/bot/*; do
    if [ -d "$mountpoint" ]; then
        perms=$(stat -c "%a" "$mountpoint" 2>/dev/null || echo "???")
        owner=$(stat -c "%U:%G" "$mountpoint" 2>/dev/null || echo "???")
        
        if [ "$perms" = "755" ] || [ "$perms" = "775" ]; then
            print_status "OK" "$mountpoint : $perms ($owner)"
        else
            print_status "WARNING" "$mountpoint : $perms ($owner) - permissions inhabituelles"
        fi
        
        # Tester l'écriture
        if sudo -u bot touch "$mountpoint/.write_test" 2>/dev/null; then
            sudo -u bot rm "$mountpoint/.write_test" 2>/dev/null
            print_status "OK" "  → Écriture possible pour user 'bot'"
        else
            print_status "ERROR" "  → Écriture IMPOSSIBLE pour user 'bot'"
        fi
    fi
done
echo ""

# 7. Historique récent des événements USB
echo "7. Événements USB Récents (5 dernières minutes)"
echo "----------------------------------------------"
journalctl -t usb-detection -t usb-storage -t usb-printer --since "5 minutes ago" --no-pager 2>/dev/null | \
    tail -20 || echo "Aucun événement récent"
echo ""

# 8. Recommandations
echo "8. Recommandations"
echo "----------------------------------------------"

if [ "$has_duplicates" = true ]; then
    echo ""
    print_status "ERROR" "MONTAGES DUPLIQUÉS DÉTECTÉS"
    echo ""
    echo "Actions correctives recommandées :"
    echo ""
    echo "  1. Démonter tous les périphériques USB :"
    echo "     sudo umount /media/bot/*"
    echo ""
    echo "  2. Retirer physiquement TOUS les périphériques USB"
    echo ""
    echo "  3. Redémarrer les services :"
    echo "     sudo systemctl restart usb-monitor.service"
    echo ""
    echo "  4. Rebrancher UN SEUL périphérique à la fois"
    echo ""
    echo "  5. Vérifier le montage :"
    echo "     findmnt | grep /media"
    echo ""
fi

if [ -f /etc/udev/rules.d/99-usb-air-leakage-test.rules ]; then
    echo ""
    print_status "WARNING" "ANCIEN SYSTÈME DE RÈGLES ACTIF"
    echo ""
    echo "Action recommandée : Désactiver l'ancien système"
    echo ""
    echo "  sudo mv /etc/udev/rules.d/99-usb-air-leakage-test.rules \\"
    echo "          /etc/udev/rules.d/99-usb-air-leakage-test.rules.disabled"
    echo "  sudo udevadm control --reload-rules"
    echo "  sudo udevadm trigger"
    echo ""
fi

# 9. Vérification de l'intégrité UUID
echo "9. Analyse des UUID (Clés Clonées?)"
echo "----------------------------------------------"
declare -A uuid_count
for dev in /dev/sd[a-z][0-9]*; do
    if [ -b "$dev" ]; then
        uuid=$(lsblk -no UUID "$dev" 2>/dev/null || echo "")
        if [ -n "$uuid" ]; then
            if [ -n "${uuid_count[$uuid]:-}" ]; then
                uuid_count[$uuid]="${uuid_count[$uuid]} $dev"
            else
                uuid_count[$uuid]="$dev"
            fi
        fi
    fi
done

for uuid in "${!uuid_count[@]}"; do
    dev_list="${uuid_count[$uuid]}"
    dev_array=($dev_list)
    if [ ${#dev_array[@]} -gt 1 ]; then
        print_status "WARNING" "UUID $uuid utilisé par ${#dev_array[@]} devices :"
        for d in "${dev_array[@]}"; do
            echo "    - $d"
        done
        echo "    → Vérifiez si ce sont des clés USB clonées ou des partitions miroir"
    fi
done
echo ""

echo "============================================================"
echo "Diagnostic Terminé"
echo "============================================================"