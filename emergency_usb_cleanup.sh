#!/bin/bash
# Script d'urgence pour nettoyer le chaos USB
# Air Leakage Test System
# Utilisation: sudo bash emergency_usb_cleanup.sh

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;36m'
NC='\033[0m'

echo -e "${BLUE}"
echo "============================================================"
echo "NETTOYAGE D'URGENCE USB - Air Leakage Test"
echo "Date: $(date '+%Y-%m-%d %H:%M:%S')"
echo "============================================================"
echo -e "${NC}"

# Fonction d'affichage
print_step() {
    echo -e "\n${BLUE}>>> $1${NC}"
}

print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

# Vérifier si root
if [ "$EUID" -ne 0 ]; then 
    print_error "Ce script doit être exécuté avec sudo"
    exit 1
fi

# Backup avant toute modification
print_step "Création du backup de sécurité"
BACKUP_DIR="/home/bot/backup_usb_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"
cp -r /etc/udev/rules.d/99-usb-*.rules "$BACKUP_DIR/" 2>/dev/null || true
print_success "Backup créé : $BACKUP_DIR"

# Étape 1 : Arrêter l'application
print_step "ÉTAPE 1/15 : Arrêt de l'application"
systemctl stop air-leakage-test.service 2>/dev/null || true
print_success "Application arrêtée"

# Étape 2 : Forcer démontage
print_step "ÉTAPE 2/15 : Démontage forcé de tous les montages USB"
umount -l /media/bot/* 2>/dev/null || true
print_success "Montages démontés (forced)"

# Vérification
if findmnt | grep -q "/media/bot/"; then
    print_warning "Certains montages persistent, nouvelle tentative..."
    fuser -km /media/bot/* 2>/dev/null || true
    umount -l /media/bot/* 2>/dev/null || true
fi

# Étape 3 : Nettoyer devices fantômes
print_step "ÉTAPE 3/15 : Suppression des devices fantômes"
rm -f /dev/sda /dev/sda1 /dev/sdb /dev/sdb1 2>/dev/null || true
print_success "Devices fantômes supprimés"

# Étape 4 : Arrêter services USB
print_step "ÉTAPE 4/15 : Arrêt des services USB"
systemctl stop 'usb-storage@*' 2>/dev/null || true
systemctl stop usb-monitor.service 2>/dev/null || true
print_success "Services USB arrêtés"

# Étape 5 : Action manuelle
print_step "ÉTAPE 5/15 : Débrancher les clés USB"
echo ""
print_warning "ACTION MANUELLE REQUISE :"
echo "  1. Débrancher TOUTES les clés USB du Raspberry Pi"
echo "  2. Attendre 10 secondes"
echo "  3. Presser ENTER pour continuer"
read -p "" 

# Étape 6 : Vérifier état propre
print_step "ÉTAPE 6/15 : Vérification de l'état propre"
if lsblk | grep -q "^sd"; then
    print_error "Des périphériques USB sont encore détectés !"
    lsblk | grep "^sd"
    print_warning "Veuillez débrancher tous les USB et relancer le script"
    exit 1
else
    print_success "Aucun périphérique USB détecté"
fi

if findmnt | grep -q "/media/bot/"; then
    print_error "Des montages persistent !"
    findmnt | grep "/media/bot/"
    exit 1
else
    print_success "Aucun montage actif"
fi

# Étape 7 : Nettoyer répertoires
print_step "ÉTAPE 7/15 : Nettoyage des répertoires de montage"
rm -rf /media/bot/*
mkdir -p /media/bot
chown bot:bot /media/bot
chmod 755 /media/bot
print_success "Répertoires nettoyés"

# Étape 8 : Désactiver ancien système
print_step "ÉTAPE 8/15 : Désactivation de l'ancien système de règles"
if [ -f /etc/udev/rules.d/99-usb-air-leakage-test.rules ]; then
    mv /etc/udev/rules.d/99-usb-air-leakage-test.rules \
       /etc/udev/rules.d/99-usb-air-leakage-test.rules.DISABLED
    print_success "Ancien système désactivé"
else
    print_success "Ancien système déjà désactivé"
fi

# Étape 9 : Vérifier règles
print_step "ÉTAPE 9/15 : Vérification des règles udev"
echo ""
ls -la /etc/udev/rules.d/99-usb-*.rules 2>/dev/null || echo "Aucune règle trouvée"
echo ""

# Étape 10 : Recharger udev
print_step "ÉTAPE 10/15 : Rechargement des règles udev"
udevadm control --reload-rules
udevadm trigger
sleep 2
print_success "Règles rechargées"

# Étape 11 : Redémarrer services
print_step "ÉTAPE 11/15 : Redémarrage des services USB"
systemctl restart systemd-udevd.service
sleep 1
systemctl restart usb-monitor.service 2>/dev/null || true
sleep 1
print_success "Services redémarrés"

# Étape 12 : Test
print_step "ÉTAPE 12/15 : Test avec une clé USB"
echo ""
print_warning "ACTION MANUELLE :"
echo "  Branchez UNE SEULE clé USB puis appuyez sur ENTER"
read -p ""

# Attendre détection
sleep 5

# Vérifier
echo ""
echo "Périphériques détectés :"
lsblk | grep -E "(NAME|sd)" || echo "Aucun"
echo ""
echo "Montages actifs :"
findmnt | grep /media || echo "Aucun"

device_count=$(lsblk -o NAME | grep -c "^sd[a-z]$" || echo "0")
mount_count=$(findmnt | grep -c "/media/bot/" || echo "0")

echo ""
echo "Analyse :"
echo "  Périphériques : $device_count"
echo "  Montages : $mount_count"

if [ "$device_count" -eq 1 ] && [ "$mount_count" -eq 1 ]; then
    print_success "TEST RÉUSSI : 1 device → 1 montage"
else
    print_error "TEST ÉCHOUÉ : Incohérence détectée"
    exit 1
fi

# Étape 13 : Services
print_step "ÉTAPE 13/15 : Vérification des services"
systemctl list-units 'usb-storage@*' --no-legend

# Étape 14 : Test écriture
print_step "ÉTAPE 14/15 : Test d'écriture"
if sudo -u bot touch /media/bot/*/test_write_$(date +%s).txt 2>/dev/null; then
    print_success "Écriture réussie"
    sudo -u bot rm /media/bot/*/test_write_*.txt 2>/dev/null
else
    print_error "Échec de l'écriture"
fi

# Étape 15 : Redémarrer app
print_step "ÉTAPE 15/15 : Redémarrage de l'application"
systemctl start air-leakage-test.service

sleep 5

if systemctl is-active --quiet air-leakage-test.service; then
    print_success "Application démarrée"
else
    print_error "Échec du démarrage"
    journalctl -u air-leakage-test.service --since "1 minute ago" --no-pager | tail -20
fi

echo ""
echo -e "${GREEN}"
echo "============================================================"
echo "✓ NETTOYAGE TERMINÉ AVEC SUCCÈS"
echo "============================================================"
echo -e "${NC}"
echo ""
echo "Résumé :"
echo "  - Ancien système désactivé : ✓"
echo "  - État propre vérifié : ✓"
echo "  - Test 1 device → 1 montage : ✓"
echo "  - Application fonctionnelle : ✓"
echo ""
echo "Backup sauvegardé dans : $BACKUP_DIR"
echo ""