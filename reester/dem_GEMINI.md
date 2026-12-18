### ---ISP---

```bash
hostnamectl set-hostname isp
mkdir -p /etc/net/ifaces/enp6s{19,20,21}
printf "TYPE=eth\nBOOTPROTO=dhcp\n" > /etc/net/ifaces/enp6s19/options
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp6s20/options
echo "172.16.1.1/28" > /etc/net/ifaces/enp6s20/ipv4address
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp6s21/options
echo "172.16.2.1/28" > /etc/net/ifaces/enp6s21/ipv4address
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
sed -i 's/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g' /etc/sysctl.conf
systemctl restart network
apt-get update && apt-get install -y iptables
iptables -t nat -C POSTROUTING -s 172.16.1.0/28 -o enp6s19 -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -s 172.16.1.0/28 -o enp6s19 -j MASQUERADE
iptables -t nat -C POSTROUTING -s 172.16.2.0/28 -o enp6s19 -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -s 172.16.2.0/28 -o enp6s19 -j MASQUERADE
mkdir -p /etc/sysconfig
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables

# Проверки ISP
sysctl net.ipv4.ip_forward
ip -br a
ip r
iptables -t nat -L POSTROUTING -n -v
```

### ---hq-rtr--- (ВКЛЮЧИТЬ VLAN-ТЕГИ!)

```bash
hostnamectl set-hostname hq-rtr.au-team.irpo
mkdir -p /etc/net/ifaces/enp6s{20,22} /etc/net/ifaces/gre1
printf "TYPE=iptun\nTUNTYPE=gre\nTUNLOCAL=172.16.1.2\nTUNREMOTE=172.16.2.2\nTUNOPTIONS='ttl 64'\nHOST=enp6s20\n" > /etc/net/ifaces/gre1/options
echo "10.10.10.1/30" > /etc/net/ifaces/gre1/ipv4address
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp6s20/options
echo "172.16.1.2/28" > /etc/net/ifaces/enp6s20/ipv4address
echo "default via 172.16.1.1" > /etc/net/ifaces/enp6s20/ipv4route
printf "TYPE=eth\n" > /etc/net/ifaces/enp6s22/options
mkdir -p /etc/net/ifaces/enp6s22.{100,200,999}
printf "TYPE=vlan\nHOST=enp6s22\nVID=100\n" > /etc/net/ifaces/enp6s22.100/options
printf "TYPE=vlan\nHOST=enp6s22\nVID=200\n" > /etc/net/ifaces/enp6s22.200/options
printf "TYPE=vlan\nHOST=enp6s22\nVID=999\n" > /etc/net/ifaces/enp6s22.999/options
echo "192.168.10.1/27" > /etc/net/ifaces/enp6s22.100/ipv4address
echo "192.168.20.1/28" > /etc/net/ifaces/enp6s22.200/ipv4address
echo "192.168.99.1/29" > /etc/net/ifaces/enp6s22.999/ipv4address
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
sed -i 's/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g' /etc/sysctl.conf
systemctl restart network

apt-get update && apt-get install -y iptables frr dhcp-server
iptables -t nat -C POSTROUTING -o enp6s20 -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -o enp6s20 -j MASQUERADE
mkdir -p /etc/sysconfig
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables

useradd -m net_admin 2>/dev/null || true
echo "net_admin:P@ssw0rd" | chpasswd
usermod -aG wheel net_admin
echo "net_admin ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/net_admin
chmod 0440 /etc/sudoers.d/net_admin

sed -i 's/ospfd=no/ospfd=yes/g' /etc/frr/daemons
systemctl enable --now frr
vtysh <<'EOF'
configure terminal
router ospf
 passive-interface default
 network 10.10.10.0/30 area 0
 network 192.168.10.0/27 area 0
 network 192.168.20.0/28 area 0
 network 192.168.99.0/29 area 0
exit
interface gre1
 no ip ospf passive
 ip ospf authentication message-digest
 ip ospf message-digest-key 1 md5 P@ssw0rd
exit
end
write memory
EOF

sed -i "s/DHCPDARGS=.*/DHCPDARGS='enp6s22.200'/g" /etc/sysconfig/dhcpd
cat <<'EOF' > /etc/dhcp/dhcpd.conf
option domain-name "au-team.irpo";
option domain-name-servers 192.168.10.2;
default-lease-time 6000;
max-lease-time 72000;
authoritative;
subnet 192.168.20.0 netmask 255.255.255.240 {
  range 192.168.20.2 192.168.20.6;
  option routers 192.168.20.1;
}
EOF
systemctl enable --now dhcpd

# Проверки hq-rtr
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
vtysh -c "show ip route ospf"
ping -c 2 10.10.10.2
systemctl status --no-pager dhcpd
```

### ---hq-srv--- (VLAN 100)

```bash
hostnamectl set-hostname hq-srv.au-team.irpo
mkdir -p /etc/net/ifaces/enp6s22
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp6s22/options
echo "192.168.10.2/27" > /etc/net/ifaces/enp6s22/ipv4address
echo "default via 192.168.10.1" > /etc/net/ifaces/enp6s22/ipv4route
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
systemctl restart network

apt-get update && apt-get install -y dnsmasq
useradd -m -u 1010 sshuser 2>/dev/null || true
echo "sshuser:P@ssw0rd" | chpasswd
usermod -aG wheel sshuser
echo "sshuser ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/sshuser
chmod 0440 /etc/sudoers.d/sshuser

mkdir -p /etc/openssh
echo "Authorized access only" > /etc/openssh/banner
grep -q '^Port 2026' /etc/openssh/sshd_config || cat <<'EOF' >> /etc/openssh/sshd_config
Port 2026
AllowUsers sshuser
MaxAuthTries 2
Banner /etc/openssh/banner
EOF
systemctl restart sshd

cat <<'EOF' > /etc/dnsmasq.conf
no-hosts
server=77.88.8.8
cache-size=1000
all-servers
no-negcache
interface=*
host-record=hq-rtr.au-team.irpo,192.168.10.1
host-record=hq-rtr.au-team.irpo,192.168.20.1
host-record=hq-rtr.au-team.irpo,192.168.99.1
host-record=hq-srv.au-team.irpo,192.168.10.2
host-record=hq-cli.au-team.irpo,192.168.20.2
address=/br-rtr.au-team.irpo/192.168.1.1
address=/br-srv.au-team.irpo/192.168.2.2
address=/docker.au-team.irpo/172.16.1.1
address=/web.au-team.irpo/172.16.2.1
EOF
systemctl enable --now dnsmasq.service

# Проверки hq-srv
ip -br a
ip r
ss -tlnp | grep -E '2026|53'
host hq-srv.au-team.irpo 127.0.0.1
host br-rtr.au-team.irpo 127.0.0.1
```

### ---hq-cli--- (VLAN 200)

```bash
hostnamectl set-hostname hq-cli.au-team.irpo
mkdir -p /etc/net/ifaces/enp6s22
printf "TYPE=eth\nBOOTPROTO=dhcp\n" > /etc/net/ifaces/enp6s22/options
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
systemctl restart network
apt-get update

# Проверки hq-cli
ip -br a
ip r
cat /etc/resolv.conf
ping -c 2 192.168.10.2
```

### ---br-rtr---

```bash
hostnamectl set-hostname br-rtr.au-team.irpo
mkdir -p /etc/net/ifaces/enp6s21 /etc/net/ifaces/enp7s2 /etc/net/ifaces/gre1
printf "TYPE=iptun\nTUNTYPE=gre\nTUNLOCAL=172.16.2.2\nTUNREMOTE=172.16.1.2\nTUNOPTIONS='ttl 64'\nHOST=enp6s21\n" > /etc/net/ifaces/gre1/options
echo "10.10.10.2/30" > /etc/net/ifaces/gre1/ipv4address
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp6s21/options
echo "172.16.2.2/28" > /etc/net/ifaces/enp6s21/ipv4address
echo "default via 172.16.2.1" > /etc/net/ifaces/enp6s21/ipv4route
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp7s2/options
echo "192.168.1.1/28" > /etc/net/ifaces/enp7s2/ipv4address
rm -f /etc/net/ifaces/enp7s2/ipv4route
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
sed -i 's/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g' /etc/sysctl.conf
systemctl restart network

apt-get update && apt-get install -y iptables frr
iptables -t nat -C POSTROUTING -o enp6s21 -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -o enp6s21 -j MASQUERADE
mkdir -p /etc/sysconfig
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables

useradd -m net_admin 2>/dev/null || true
echo "net_admin:P@ssw0rd" | chpasswd
usermod -aG wheel net_admin
echo "net_admin ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/net_admin
chmod 0440 /etc/sudoers.d/net_admin

sed -i 's/ospfd=no/ospfd=yes/g' /etc/frr/daemons
systemctl enable --now frr
vtysh <<'EOF'
configure terminal
router ospf
 passive-interface default
 network 10.10.10.0/30 area 0
 network 192.168.1.0/28 area 0
exit
interface gre1
 no ip ospf passive
 ip ospf authentication message-digest
 ip ospf message-digest-key 1 md5 P@ssw0rd
exit
end
write memory
EOF

# Проверки br-rtr
sysctl net.ipv4.ip_forward
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
ping -c 2 10.10.10.1
ping -c 2 192.168.1.2
```

### ---br-fw---

```bash
hostnamectl set-hostname br-fw.au-team.irpo
mkdir -p /etc/net/ifaces/enp7s{2,3}
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp7s2/options
echo "192.168.1.2/28" > /etc/net/ifaces/enp7s2/ipv4address
echo "default via 192.168.1.1" > /etc/net/ifaces/enp7s2/ipv4route
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp7s3/options
echo "192.168.2.1/28" > /etc/net/ifaces/enp7s3/ipv4address
rm -f /etc/net/ifaces/enp7s3/ipv4route
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
sed -i 's/net.ipv4.ip_forward = 0/net.ipv4.ip_forward = 1/g' /etc/sysctl.conf
systemctl restart network

apt-get update && apt-get install -y iptables frr
iptables -t nat -C POSTROUTING -o enp7s2 -j MASQUERADE 2>/dev/null || \
  iptables -t nat -A POSTROUTING -o enp7s2 -j MASQUERADE
mkdir -p /etc/sysconfig
iptables-save > /etc/sysconfig/iptables
systemctl enable --now iptables

sed -i 's/ospfd=no/ospfd=yes/g' /etc/frr/daemons
systemctl enable --now frr
vtysh <<'EOF'
configure terminal
router ospf
 passive-interface default
 network 192.168.2.0/28 area 0
 network 192.168.1.0/28 area 0
exit
interface enp7s2
 no ip ospf passive
exit
end
write memory
EOF

# Проверки br-fw
sysctl net.ipv4.ip_forward
ip -br a
ip r
vtysh -c "show ip ospf neighbor"
ping -c 2 192.168.1.1
ping -c 2 192.168.2.2
```

### ---br-srv---

```bash
hostnamectl set-hostname br-srv.au-team.irpo
mkdir -p /etc/net/ifaces/enp7s3
printf "TYPE=eth\nBOOTPROTO=static\n" > /etc/net/ifaces/enp7s3/options
echo "192.168.2.2/28" > /etc/net/ifaces/enp7s3/ipv4address
echo "default via 192.168.2.1" > /etc/net/ifaces/enp7s3/ipv4route
printf "nameserver 77.88.8.8\nnameserver 8.8.8.8\n" > /etc/resolv.conf
systemctl restart network

apt-get update
useradd -m -u 1010 sshuser 2>/dev/null || true
echo "sshuser:P@ssw0rd" | chpasswd
usermod -aG wheel sshuser
echo "sshuser ALL=(ALL:ALL) NOPASSWD: ALL" > /etc/sudoers.d/sshuser
chmod 0440 /etc/sudoers.d/sshuser

mkdir -p /etc/openssh
echo "Authorized access only" > /etc/openssh/banner
grep -q '^Port 2026' /etc/openssh/sshd_config || cat <<'EOF' >> /etc/openssh/sshd_config
Port 2026
AllowUsers sshuser
MaxAuthTries 2
Banner /etc/openssh/banner
EOF
systemctl restart sshd

# Проверки br-srv
ip -br a
ip r
ss -tlnp | grep 2026
ping -c 2 192.168.2.1
ping -c 2 192.168.1.1
```
